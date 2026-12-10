import type { ZodType } from "zod"
import type { FormMutationResult, SchemaIssue } from "./form-mutation-result.ts"
import {
  FieldValidationError,
  toFormMutationError,
} from "./form-mutation-result.ts"
import { pagedOutputSchemaOf, withPageSchema } from "./page-schemas.ts"
import type { Page, PageInput, PageLimits, PageOptions } from "./pages.ts"
import { describePage, toPageLimits } from "./pages.ts"

/**
 * The slice of a schema `defineQuery` and `defineMutation` need: a throwing
 * `parse`, plus the Standard Schema `types` marker they read the caller-facing
 * input type from. Zod 4 schemas satisfy it as they are; so does anything else
 * that implements Standard Schema and exposes `parse`.
 */
export interface DefinitionSchema<TInput, TParsedInput> {
  readonly "~standard": {
    readonly types?:
      | { readonly input: TInput; readonly output: TParsedInput }
      | undefined
  }
  parse: (input: unknown) => TParsedInput
}

/**
 * The Zod schema of what a query answers a model, as JSON: `z.iso.datetime()`
 * where `run` returns a `Date`. The AI tools check each output against it.
 */
export type OutputSchema = ZodType

/**
 * The JSON `run`'s result must make: what `TOutputSchema` takes. `unknown` for
 * a schema typed only by its output, such as `z.ZodType<Post>`.
 */
export type OutputSchemaInput<TOutputSchema> = TOutputSchema extends {
  readonly _zod: { readonly input: unknown }
}
  ? TOutputSchema["_zod"]["input"]
  : unknown

/**
 * What `run` may resolve to where its `outputSchema` takes `TJson`: a value
 * whose JSON is `TJson`, or `undefined` where JSON sends `null`.
 */
export type RunResultFor<TJson> =
  SerializesTo<TJson> | (null extends TJson ? undefined : never)

/** The values whose JSON is `TJson`, such as a `Date` for a string. */
type SerializesTo<TJson> = unknown extends TJson
  ? unknown
  : TJson extends string
    ? TJson | { toJSON: () => TJson }
    : TJson extends readonly (infer TItem)[]
      ? readonly SerializesTo<TItem>[]
      : { [TKey in keyof TJson]: SerializesTo<TJson[TKey]> }

/**
 * What a request context must carry for `defineQuery`, `defineMutation` and
 * `defineFormMutation` to hand it over.
 */
export interface DefinitionContext<TDb> {
  readonly db: TDb
}

/**
 * A definition's body: the RLS-bound `db`, the parsed input, and the context.
 */
export type DefinitionHandler<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
  TResult,
> = (
  db: TContext["db"],
  input: TParsedInput,
  context: TContext
) => TResult | Promise<TResult>

/**
 * A query's `run`, as a conditional on `TResult`, so TypeScript fills in the
 * inferred `outputSchema` and a literal such as `"open"` doesn't widen.
 */
type QueryRun<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
  TResult,
> = [TResult] extends [unknown]
  ? DefinitionHandler<TContext, TParsedInput, TResult>
  : never

/**
 * What `defineQuery` and `defineMutation` resolve to: the handler's result,
 * with `undefined` (and `void`) replaced by `null`.
 */
export type DefinitionValue<TResult> = undefined extends TResult
  ? Exclude<Exclude<TResult, undefined>, void> | null
  : TResult

/** A field's value as an approval step shows it, before and after a write. */
export type ChangeValue = string | number | boolean | null

/**
 * What a mutation is about to change, for an approval step to show before it
 * runs: the record as the user knows it, and each field it moves, old → new.
 * A field the mutation creates has `from: null`.
 */
export interface ChangeDescription {
  readonly changes: readonly {
    readonly field: string
    readonly from: ChangeValue
    readonly to: ChangeValue
  }[]
  /** The record, named the way the user knows it: "Invoice INV-0042 (Acme)". */
  readonly entity: string
}

/**
 * Reads, under the caller's RLS, what a mutation would change. The
 * definition's `describe` calls it with the parsed input, before the mutation
 * runs, on a read-only `db`. Wrap several reads in `db.transaction` for one
 * snapshot.
 */
export type DescribeChange<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
> = (
  db: TContext["db"],
  input: TParsedInput,
  context: TContext
) => ChangeDescription | Promise<ChangeDescription>

/**
 * Decides whether the caller may run a mutation. It gets what
 * `DescribeChange` gets, and runs after the input parses and the context
 * resolves, before the handler (and before `describeChange` on
 * `definition.describe`). Resolve `false` to refuse: `defineMutation` then
 * throws a `MutationNotAllowedError` and `defineFormMutation` resolves to a
 * form error.
 */
export type AllowMutation<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
> = (
  db: TContext["db"],
  input: TParsedInput,
  context: TContext
) => boolean | Promise<boolean>

/**
 * The handler of a positional `defineMutation` or `defineFormMutation` with an
 * `allow` check: `run` is the function the plain form takes.
 */
export interface GuardedMutationHandler<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
  TResult,
> {
  allow: AllowMutation<TContext, TParsedInput>
  run: DefinitionHandler<TContext, TParsedInput, TResult>
}

/**
 * What a refused mutation throws, or a form mutation turns into a form error.
 * Its message says "action", the plain word for the person a form shows it to.
 */
export class MutationNotAllowedError extends Error {
  constructor() {
    super("This action is not allowed")
    this.name = "MutationNotAllowedError"
  }
}

async function assertAllowed<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
>(
  allow: AllowMutation<TContext, TParsedInput> | undefined,
  input: TParsedInput,
  context: TContext
) {
  if (allow && !(await allow(context.db, input, context))) {
    throw new MutationNotAllowedError()
  }
}

/**
 * A query's input beside `limit` and `offset`. Zod types an empty object as
 * `Record<string, never>`, so here it is `{}`.
 */
export type OwnInput<TInput> = [TInput] extends [Record<string, never>]
  ? string extends keyof TInput
    ? Record<never, never>
    : TInput
  : TInput

/**
 * The `name` and `description` a tool list shows a model. The name is 1 to 64
 * letters, digits, `_` or `-`.
 */
export interface DefinitionOptions {
  description: string
  name: string
}

/** Whether `paged` makes a query a paged one. */
type IsPaged<TPagedOption> = [TPagedOption] extends [undefined] ? false : true

/**
 * A query's `paged` key: required on a paged query, so a helper that takes
 * `PagedQueryOptions` can't leave it out.
 */
type PagedKey<TPagedOption> = [TPagedOption] extends [undefined]
  ? { paged?: undefined }
  : { paged: TPagedOption }

/** Why TypeScript refuses a paged query's schema with `limit` or `offset`. */
type LimitOrOffsetInSchema =
  "a paged query adds limit and offset to its schema, which can't hold them already"

/**
 * A paged query's schema: a Zod object without `limit` or `offset`, typed by
 * its `shape` alone, so a helper keeps the query's own types.
 */
interface PagedQuerySchema {
  readonly shape: {
    readonly [key: string]: unknown
    readonly limit?: LimitOrOffsetInSchema
    readonly offset?: LimitOrOffsetInSchema
  }
}

/**
 * What an object form query's `run` receives: the parsed input, with `limit`
 * and `offset` on a paged query.
 */
export type QueryRunInput<
  TParsedInput,
  TPaged extends boolean,
> = TPaged extends true ? TParsedInput & PageInput : TParsedInput

/**
 * What an object form query's `run` may resolve to: what its `outputSchema`
 * takes (`RunResultFor`), and on a paged query a page of them.
 */
export type QueryRunResult<TJson, TPaged extends boolean> = TPaged extends true
  ? Page<RunResultFor<TJson>>
  : RunResultFor<TJson>

/**
 * The object form of `defineQuery`. `outputSchema`, optional, is what the query
 * answers; on a paged query it is one item's, and `paged` adds `limit` and
 * `offset` to `schema`.
 */
export type QueryOptions<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TOutputSchema = OutputSchema,
  TPagedOption extends true | PageOptions | undefined = undefined,
> = DefinitionOptions &
  PagedKey<TPagedOption> & {
    outputSchema?: TOutputSchema
    run: QueryRun<
      TContext,
      QueryRunInput<TParsedInput, IsPaged<TPagedOption>>,
      TResult
    >
    // A paged query's schema must also be a Zod object without `limit` or
    // `offset`; any other query takes any Standard Schema with a `parse`.
    schema: DefinitionSchema<TInput, TParsedInput> &
      (true extends IsPaged<TPagedOption> ? PagedQuerySchema : unknown)
  }

/**
 * `QueryOptions` for a paged query, which a helper that builds paged queries
 * takes, since TypeScript can't check a `paged` whose type is a type parameter.
 */
export type PagedQueryOptions<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult extends Page<unknown>,
  TOutputSchema = OutputSchema,
> = QueryOptions<
  TContext,
  TInput,
  TParsedInput,
  TResult,
  TOutputSchema,
  true | PageOptions
>

/** What `defineQuery`'s object form returns for a query that isn't paged. */
export type DefinedQuery<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> = Defined<
  (input: TInput) => Promise<DefinitionValue<TResult>>,
  QueryDefinition<TContext, TInput, TParsedInput, TResult>
>

/**
 * What `defineQuery`'s object form returns for a paged query. Its definition
 * holds the bounds.
 */
export type DefinedPagedQuery<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> = Defined<
  (
    input: OwnInput<TInput> & Partial<PageInput>
  ) => Promise<DefinitionValue<TResult>>,
  QueryDefinition<
    TContext,
    OwnInput<TInput> & Partial<PageInput>,
    OwnInput<TParsedInput> & PageInput,
    TResult
  > & { readonly paged: PageLimits }
>

/**
 * The object form of `defineMutation`, which may take a `describeChange` and an
 * `allow` check.
 */
export interface MutationOptions<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  allow?: AllowMutation<TContext, TParsedInput>
  describeChange?: DescribeChange<TContext, TParsedInput>
  run: DefinitionHandler<TContext, TParsedInput, TResult>
  schema: DefinitionSchema<TInput, TParsedInput>
}

/** The object form of `defineFormMutation`, with its validating schema. */
export interface FormMutationOptions<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  allow?: AllowMutation<TContext, TParsedInput>
  describeChange?: DescribeChange<TContext, TParsedInput>
  run: DefinitionHandler<TContext, TParsedInput, TResult>
  schema: FormMutationSchema<TInput, TParsedInput>
}

/**
 * What the object form keeps on the export's `definition` key, so a tool list
 * can describe it to a model and run it for a caller of its own. `invoke`
 * behaves exactly like the export, with the context passed in instead of the
 * request's: parse, then `run`, then `undefined` → `null`. A query runs in a
 * read-only transaction, so a `run` that writes fails instead of slipping past
 * the host's own permission prompt, which `readOnly` lets a host skip.
 */
export interface QueryDefinition<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  invoke: (
    input: unknown,
    context: TContext
  ) => Promise<DefinitionValue<TResult>>
  readonly kind: "query"
  /**
   * The schema of what the query answers; on a paged query, of the whole page.
   */
  readonly outputSchema?: OutputSchema
  /**
   * The bounds of `limit` on a paged query, which its schema already checks;
   * absent on any other.
   */
  readonly paged?: PageLimits
  readonly readOnly: true
  run: DefinitionHandler<TContext, TParsedInput, TResult>
  schema: DefinitionSchema<TInput, TParsedInput>
}

/**
 * The counterpart of `QueryDefinition` for a mutation. A mutation always
 * needs the user's approval: `describe` parses the input as `invoke` would,
 * runs `allow` on the read-only context (throwing a `MutationNotAllowedError`
 * on `false`), then resolves to what `describeChange` reads, or `null`
 * without one.
 */
export interface MutationDefinition<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends MutationOptions<TContext, TInput, TParsedInput, TResult> {
  describe: (
    input: unknown,
    context: TContext
  ) => Promise<ChangeDescription | null>
  invoke: (
    input: unknown,
    context: TContext
  ) => Promise<DefinitionValue<TResult>>
  readonly kind: "mutation"
  readonly readOnly: false
}

/**
 * `MutationDefinition` for a form mutation: `invoke` resolves to a
 * `FormMutationResult`, and `describe` throws a `FieldValidationError` for
 * input the schema refuses, and a `MutationNotAllowedError` when `allow`
 * refuses.
 */
export interface FormMutationDefinition<
  TContext extends DefinitionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends FormMutationOptions<TContext, TInput, TParsedInput, TResult> {
  describe: (
    input: unknown,
    context: TContext
  ) => Promise<ChangeDescription | null>
  invoke: (
    input: unknown,
    context: TContext
  ) => Promise<FormMutationResult<Awaited<TResult>>>
  readonly kind: "formMutation"
  readonly readOnly: false
}

/**
 * An export built from the object form. The definition sits on its own key
 * because a function's `name` is read-only. The key is non-enumerable. Code
 * that reads it, such as a tool list, imports the export from `queries.ts` or
 * `mutations.ts`, not from the `"use server"` file, whose exports are the
 * browser's endpoints.
 */
export type Defined<TFunction, TDefinition> = TFunction & {
  readonly definition: TDefinition
}

/**
 * A mutation definition built with a `describeChange`, typed as having one. A
 * tool list that must show every change before it runs (`@zeno-lib/ai`)
 * requires it.
 */
export type Described<TDefinition extends { describeChange?: unknown }> =
  TDefinition & {
    readonly describeChange: NonNullable<TDefinition["describeChange"]>
  }

/**
 * `defineMutation(schema, handler)` returns an async function that parses its
 * argument, resolves the request context, then calls
 * `handler(db, input, context)`. A `"use server"` file that exports it makes it
 * a server action. A handler that resolves to `undefined`, such as a Drizzle
 * `findFirst` that matched no row, makes it resolve to `null`, because
 * TanStack Query rejects a query whose function resolves to `undefined`.
 *
 * `defineMutation({ name, description, schema, run, describeChange })` returns
 * the same function, with a `MutationDefinition` on its `definition` key.
 *
 * Either form takes an `allow` check, which runs after the parse and before
 * the handler. The positional form takes it with its handler:
 * `defineMutation(schema, { allow, run })`.
 */
export interface DefineMutation<TContext extends DefinitionContext<unknown>> {
  <TInput, TParsedInput, TResult>(
    schema: DefinitionSchema<TInput, TParsedInput>,
    handler:
      | DefinitionHandler<TContext, TParsedInput, TResult>
      | GuardedMutationHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<DefinitionValue<TResult>>
  <TInput, TParsedInput, TResult>(
    options: MutationOptions<TContext, TInput, TParsedInput, TResult> & {
      describeChange: DescribeChange<TContext, TParsedInput>
    }
  ): Defined<
    (input: TInput) => Promise<DefinitionValue<TResult>>,
    Described<MutationDefinition<TContext, TInput, TParsedInput, TResult>>
  >
  <TInput, TParsedInput, TResult>(
    options: MutationOptions<TContext, TInput, TParsedInput, TResult>
  ): Defined<
    (input: TInput) => Promise<DefinitionValue<TResult>>,
    MutationDefinition<TContext, TInput, TParsedInput, TResult>
  >
}

/**
 * The builder for a query. Its positional form works as `defineMutation`'s;
 * the object form, `defineQuery({ name, description, schema, run })`, marks it
 * read-only. A paged query's type arguments, written out, need `paged`'s type
 * after `OutputSchema`: `true`, or `PageOptions` for bounds.
 */
export interface DefineQuery<TContext extends DefinitionContext<unknown>> {
  <TInput, TParsedInput, TResult>(
    schema: DefinitionSchema<TInput, TParsedInput>,
    handler: DefinitionHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<DefinitionValue<TResult>>
  // One signature, so TypeScript reports a mistake where it is, not as another
  // overload's.
  <
    TInput,
    TParsedInput,
    TResult extends QueryRunResult<
      OutputSchemaInput<TOutputSchema>,
      IsPaged<TPagedOption>
    >,
    TOutputSchema extends OutputSchema = OutputSchema,
    TPagedOption extends true | PageOptions | undefined = undefined,
  >(
    options: QueryOptions<
      TContext,
      TInput,
      TParsedInput,
      TResult,
      TOutputSchema,
      TPagedOption
    >
  ): IsPaged<TPagedOption> extends true
    ? DefinedPagedQuery<TContext, TInput, TParsedInput, TResult>
    : DefinedQuery<TContext, TInput, TParsedInput, TResult>
}

// The tool name rules of MCP and of the model APIs, intersected.
const DEFINITION_NAME = /^[A-Za-z0-9_-]{1,64}$/u

// Checks the name when the module loads, rather than when a tool list first
// reaches a model, and puts the definition on its non-enumerable key.
function withDefinition<TFunction extends object, TDefinition>(
  exported: TFunction,
  definition: TDefinition & { name: string }
): Defined<TFunction, TDefinition> {
  if (!DEFINITION_NAME.test(definition.name)) {
    throw new TypeError(
      `"${definition.name}" is not a valid definition name: use 1 to 64 letters, digits, "_" or "-"`
    )
  }
  return Object.defineProperty(exported, "definition", {
    value: Object.freeze(definition),
  }) as Defined<TFunction, TDefinition>
}

// Parse, then resolve the context, then check `allow`, then run: the order both
// the export and `invoke` follow.
function createRunner<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
  TResult,
>(
  schema: DefinitionSchema<unknown, TParsedInput>,
  handler: DefinitionHandler<TContext, TParsedInput, TResult>,
  allow?: AllowMutation<TContext, TParsedInput>
) {
  return async (
    input: unknown,
    getContext: () => TContext | Promise<TContext>
  ): Promise<DefinitionValue<TResult>> => {
    const parsed = schema.parse(input)
    const context = await getContext()
    await assertAllowed(allow, parsed, context)
    const result = await handler(context.db, parsed, context)

    return (result ?? null) as DefinitionValue<TResult>
  }
}

type AnySchema = DefinitionSchema<unknown, unknown> &
  FormMutationSchema<unknown, unknown>

// The options only defineQuery takes.
interface QueryOnlyOptions {
  outputSchema?: OutputSchema
  paged?: true | PageOptions
}

type AnyOptions<TContext extends DefinitionContext<unknown>> = Omit<
  MutationOptions<TContext, unknown, unknown, unknown>,
  "schema"
> &
  QueryOnlyOptions & { schema: AnySchema }

type AnyHandler<TContext extends DefinitionContext<unknown>> =
  DefinitionHandler<TContext, unknown, unknown>

type AnyGuardedHandler<TContext extends DefinitionContext<unknown>> =
  GuardedMutationHandler<TContext, unknown, unknown>

// How a definition runs a call: parse, resolve the context, check any `allow`,
// then run.
type Runner<TContext extends DefinitionContext<unknown>> = (
  input: unknown,
  getContext: () => TContext | Promise<TContext>
) => Promise<unknown>

// A query's options as the definition keeps them. A paged one's schema,
// description and outputSchema gain the page.
function prepareQueryOptions<TContext extends DefinitionContext<unknown>>({
  outputSchema,
  paged: pagedOption,
  ...options
}: AnyOptions<TContext>) {
  const paged = pagedOption ? toPageLimits(pagedOption) : undefined
  if (!paged) {
    return { options, outputSchema, paged }
  }
  const pagedOutputSchema = outputSchema && pagedOutputSchemaOf(outputSchema)
  return {
    options: {
      ...options,
      description: `${options.description} ${describePage(paged)}`,
      schema: withPageSchema(options.name, options.schema, paged) as AnySchema,
    },
    outputSchema: pagedOutputSchema,
    paged,
  }
}

// A mutation's definition, all but its `kind`, given how it runs and how
// `describe` parses its input. `describe` checks `allow`, then reads, on the
// context `toReadOnlyContext` gives.
function toMutationDefinition<TContext extends DefinitionContext<unknown>>(
  options: AnyOptions<TContext>,
  runner: Runner<TContext>,
  parse: (input: unknown) => unknown,
  toReadOnlyContext: (context: TContext) => TContext
) {
  const { allow, describeChange } = options
  return {
    ...(describeChange ? { describeChange } : {}),
    describe: async (input: unknown, context: TContext) => {
      const parsed = await parse(input)
      const readOnlyContext = toReadOnlyContext(context)
      await assertAllowed(allow, parsed, readOnlyContext)
      return describeChange
        ? describeChange(readOnlyContext.db, parsed, readOnlyContext)
        : null
    },
    description: options.description,
    invoke: (input: unknown, context: TContext) => runner(input, () => context),
    name: options.name,
    readOnly: false,
    run: options.run,
    schema: options.schema,
  }
}

/**
 * Binds `defineMutation` to a request-context resolver. Deliberately not a
 * `"use server"` module: it only returns a function. The app's `mutations.ts`
 * exports what it builds, and a `"use server"` file (`actions.ts`) exports
 * again those the browser calls.
 *
 * Input is parsed before the context is resolved, so a malformed call fails
 * without a session round trip, and the handler never sees an unparsed value.
 * `toReadOnlyContext` gives the read-only context `describe` reads through.
 */
export function createDefineMutation<
  TContext extends DefinitionContext<unknown>,
>(
  getContext: () => Promise<TContext>,
  toReadOnlyContext: (context: TContext) => TContext
): DefineMutation<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext> | AnyGuardedHandler<TContext>
  ) => {
    if (handler) {
      const schema = schemaOrOptions as AnySchema
      const runner =
        typeof handler === "function"
          ? createRunner(schema, handler)
          : createRunner(schema, handler.run, handler.allow)
      return (input: unknown) => runner(input, getContext)
    }
    const options = schemaOrOptions as AnyOptions<TContext>
    const runner = createRunner(options.schema, options.run, options.allow)
    return withDefinition((input: unknown) => runner(input, getContext), {
      ...toMutationDefinition(
        options,
        runner,
        (input) => options.schema.parse(input),
        toReadOnlyContext
      ),
      kind: "mutation",
    })
  }) as DefineMutation<TContext>
}

/**
 * Binds `defineQuery` to a request-context resolver, as `createDefineMutation`.
 * The object form runs every call through `toReadOnlyContext`.
 */
export function createDefineQuery<TContext extends DefinitionContext<unknown>>(
  getContext: () => Promise<TContext>,
  toReadOnlyContext: (context: TContext) => TContext
): DefineQuery<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext>
  ) => {
    if (handler) {
      const runner = createRunner(schemaOrOptions as AnySchema, handler)
      return (input: unknown) => runner(input, getContext)
    }
    const { options, outputSchema, paged } = prepareQueryOptions(
      schemaOrOptions as AnyOptions<TContext>
    )
    const runner = createRunner(options.schema, options.run)
    return withDefinition(
      (input: unknown) =>
        runner(input, async () => toReadOnlyContext(await getContext())),
      {
        description: options.description,
        invoke: (input: unknown, context: TContext) =>
          runner(input, () => toReadOnlyContext(context)),
        kind: "query",
        name: options.name,
        ...(outputSchema ? { outputSchema } : {}),
        ...(paged ? { paged } : {}),
        readOnly: true,
        run: options.run,
        schema: options.schema,
      }
    )
  }) as DefineQuery<TContext>
}

/**
 * The schema `defineFormMutation` needs: the Standard Schema `validate`, which
 * reports failures as issues with paths instead of throwing. Zod 4 schemas
 * satisfy it as they are.
 */
export interface FormMutationSchema<TInput, TParsedInput> {
  readonly "~standard": {
    readonly types?:
      | { readonly input: TInput; readonly output: TParsedInput }
      | undefined
    readonly validate: (
      value: unknown
    ) =>
      | FormMutationSchemaResult<TParsedInput>
      | Promise<FormMutationSchemaResult<TParsedInput>>
  }
}

type FormMutationSchemaResult<TParsedInput> =
  | { readonly value: TParsedInput; readonly issues?: undefined }
  | { readonly issues: readonly SchemaIssue[] }

/**
 * `defineFormMutation(schema, handler)` is `defineMutation` for a form: it
 * resolves to a `FormMutationResult` instead of throwing on invalid input, so
 * field errors survive Next.js's production redaction of thrown messages. The
 * object form puts a `FormMutationDefinition` on the function's `definition`
 * key.
 */
export interface DefineFormMutation<
  TContext extends DefinitionContext<unknown>,
> {
  <TInput, TParsedInput, TResult>(
    schema: FormMutationSchema<TInput, TParsedInput>,
    handler:
      | DefinitionHandler<TContext, TParsedInput, TResult>
      | GuardedMutationHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<FormMutationResult<Awaited<TResult>>>
  <TInput, TParsedInput, TResult>(
    options: FormMutationOptions<TContext, TInput, TParsedInput, TResult> & {
      describeChange: DescribeChange<TContext, TParsedInput>
    }
  ): Defined<
    (input: TInput) => Promise<FormMutationResult<Awaited<TResult>>>,
    Described<FormMutationDefinition<TContext, TInput, TParsedInput, TResult>>
  >
  <TInput, TParsedInput, TResult>(
    options: FormMutationOptions<TContext, TInput, TParsedInput, TResult>
  ): Defined<
    (input: TInput) => Promise<FormMutationResult<Awaited<TResult>>>,
    FormMutationDefinition<TContext, TInput, TParsedInput, TResult>
  >
}

/**
 * Binds `defineFormMutation` to a request-context resolver. Same order as
 * `createDefineMutation` (validate, then resolve the context, then run the
 * handler), but two failures come back as `{ ok: false, error }`: schema
 * issues, and a `FieldValidationError` thrown by the handler. Everything else
 * (an `UnauthenticatedError`, a database error) still throws.
 */
export function createDefineFormMutation<
  TContext extends DefinitionContext<unknown>,
>(
  getContext: () => Promise<TContext>,
  toReadOnlyContext: (context: TContext) => TContext
): DefineFormMutation<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext> | AnyGuardedHandler<TContext>
  ) => {
    if (handler) {
      const schema = schemaOrOptions as AnySchema
      const runner =
        typeof handler === "function"
          ? createFormRunner(schema, handler)
          : createFormRunner(schema, handler.run, handler.allow)
      return (input: unknown) => runner(input, getContext)
    }
    const options = schemaOrOptions as AnyOptions<TContext>
    const runner = createFormRunner(options.schema, options.run, options.allow)
    return withDefinition((input: unknown) => runner(input, getContext), {
      ...toMutationDefinition(
        options,
        runner,
        (input) => parseFormInput(options.schema, input),
        toReadOnlyContext
      ),
      kind: "formMutation",
    })
  }) as DefineFormMutation<TContext>
}

// How a form mutation's `describe` parses its input: the schema's issues throw
// a `FieldValidationError`.
async function parseFormInput(schema: AnySchema, input: unknown) {
  const parsed = await schema["~standard"].validate(input)
  if (parsed.issues) {
    const { fieldErrors, formErrors } = toFormMutationError(parsed.issues)
    throw new FieldValidationError(fieldErrors, { formErrors })
  }
  return parsed.value
}

function createFormRunner<
  TContext extends DefinitionContext<unknown>,
  TParsedInput,
  TResult,
>(
  schema: FormMutationSchema<unknown, TParsedInput>,
  handler: DefinitionHandler<TContext, TParsedInput, TResult>,
  allow?: AllowMutation<TContext, TParsedInput>
) {
  return async (
    input: unknown,
    getContext: () => TContext | Promise<TContext>
  ): Promise<FormMutationResult<Awaited<TResult>>> => {
    const parsed = await schema["~standard"].validate(input)
    if (parsed.issues) {
      return { error: toFormMutationError(parsed.issues), ok: false }
    }
    const context = await getContext()
    if (allow && !(await allow(context.db, parsed.value, context))) {
      return {
        error: {
          fieldErrors: {},
          formErrors: [new MutationNotAllowedError().message],
        },
        ok: false,
      }
    }

    try {
      return {
        data: await handler(context.db, parsed.value, context),
        ok: true,
      }
    } catch (error) {
      if (error instanceof FieldValidationError) {
        return { error: error.toFormMutationError(), ok: false }
      }
      throw error
    }
  }
}
