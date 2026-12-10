import type { ZodObject, ZodType } from "zod"
import type { ActionIssue, ActionResult } from "./action-result.ts"
import { FieldValidationError, toActionError } from "./action-result.ts"
import {
  describePage,
  pagedOutputSchemaOf,
  withPageSchema,
} from "./page-schemas.ts"
import type { Page, PageInput, PageLimits, PageOptions } from "./pages.ts"
import { stopAtMaxOffset, toPageLimits } from "./pages.ts"

/**
 * The slice of a schema `defineAction` needs: a throwing `parse`, plus the
 * Standard Schema `types` marker it reads the caller-facing input type from.
 * Zod 4 schemas satisfy it as they are; so does anything else that implements
 * Standard Schema and exposes `parse`.
 */
export interface ActionSchema<TInput, TParsedInput> {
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
 * What `run` may resolve to for `TJson`, the JSON its `outputSchema` takes,
 * such as a `Date` where any string goes. Past eight levels, anything goes.
 */
export type RunResultFor<TJson> = RunResultAt<TJson, []>

/**
 * `SerializesTo` where JSON sends `undefined` as `null`: an array's item, and
 * the whole output.
 */
type RunResultAt<TJson, TDepth extends 0[]> =
  | SerializesTo<TJson, TDepth>
  | (null extends TJson ? undefined : never)

/**
 * The values whose JSON is `TJson`. A `Date` in `TJson`, which a tool list
 * refuses, takes anything, and a branded number is a number, not an object.
 */
type SerializesTo<TJson, TDepth extends 0[] = []> = unknown extends TJson
  ? unknown
  : TDepth["length"] extends 8
    ? unknown
    : TJson extends string
      ? TJson | { toJSON: () => TJson }
      : TJson extends number | boolean | bigint
        ? TJson
        : TJson extends Date
          ? unknown
          : TJson extends readonly unknown[]
            ? ArrayResultAt<TJson, [...TDepth, 0]>
            : TJson extends object
              ? {
                  [TKey in keyof TJson]: SerializesTo<
                    TJson[TKey],
                    [...TDepth, 0]
                  >
                }
              : TJson

/**
 * An array, item by item. `run` may return an `undefined` item only where the
 * item takes `null`, which JSON sends instead.
 */
type ArrayResultAt<TJson extends readonly unknown[], TDepth extends 0[]> = {
  readonly [TIndex in keyof TJson]: RunResultAt<
    Exclude<TJson[TIndex], undefined>,
    TDepth
  >
}

/** What a request context must carry for `defineAction` to hand it over. */
export interface ActionContext<TDb> {
  readonly db: TDb
}

/** An action's body: the RLS-bound `db`, the parsed input, and the context. */
export type ActionHandler<
  TContext extends ActionContext<unknown>,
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
  TContext extends ActionContext<unknown>,
  TParsedInput,
  TResult,
> = [TResult] extends [unknown]
  ? ActionHandler<TContext, TParsedInput, TResult>
  : never

/**
 * What an action resolves to: the handler's result, with `undefined` (and
 * `void`) replaced by `null`.
 */
export type ActionValue<TResult> = undefined extends TResult
  ? Exclude<Exclude<TResult, undefined>, void> | null
  : TResult

/** A field's value as an approval step shows it, before and after a write. */
export type ChangeValue = string | number | boolean | null

/**
 * What a write is about to change, for an approval step to show before it
 * runs: the record as the user knows it, and each field it moves, old → new.
 * A field the write creates has `from: null`.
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
 * Reads, under the caller's RLS, what a write would change. The definition's
 * `describe` calls it with the parsed input, before the write runs, on a
 * read-only `db`. Wrap several reads in `db.transaction` for one snapshot.
 */
export type DescribeChange<
  TContext extends ActionContext<unknown>,
  TParsedInput,
> = (
  db: TContext["db"],
  input: TParsedInput,
  context: TContext
) => ChangeDescription | Promise<ChangeDescription>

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
  TContext extends ActionContext<unknown>,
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
    schema: ActionSchema<TInput, TParsedInput> &
      (true extends IsPaged<TPagedOption> ? PagedQuerySchema : unknown)
  }

/**
 * `QueryOptions` for a paged query, which a helper that builds paged queries
 * takes, since TypeScript can't check a `paged` whose type is a type parameter.
 */
export type PagedQueryOptions<
  TContext extends ActionContext<unknown>,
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

/**
 * The page a paged query answers: its `hasMore` is a `boolean`, whatever
 * `run`'s type says, since it turns `false` past `maxOffset`.
 */
type PagedOutput<TResult> = {
  [TKey in keyof TResult]: TKey extends "hasMore" ? boolean : TResult[TKey]
}

/** What `defineQuery`'s object form returns for a query that isn't paged. */
export type DefinedQuery<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> = Defined<
  (input: TInput) => Promise<ActionValue<TResult>>,
  QueryDefinition<TContext, TInput, TParsedInput, TResult>
>

/**
 * What `defineQuery`'s object form returns for a paged query. Its definition
 * holds the bounds.
 */
export type DefinedPagedQuery<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> = Defined<
  (
    input: OwnInput<TInput> & Partial<PageInput>
  ) => Promise<ActionValue<PagedOutput<TResult>>>,
  QueryDefinition<
    TContext,
    OwnInput<TInput> & Partial<PageInput>,
    OwnInput<TParsedInput> & PageInput,
    PagedOutput<TResult>
  > & { readonly paged: PageLimits }
>

/** The object form of `defineAction`, which may take a `describeChange`. */
export interface ActionOptions<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  describeChange?: DescribeChange<TContext, TParsedInput>
  run: ActionHandler<TContext, TParsedInput, TResult>
  schema: ActionSchema<TInput, TParsedInput>
}

/** The object form of `defineFormAction`, with its validating schema. */
export interface FormActionOptions<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  describeChange?: DescribeChange<TContext, TParsedInput>
  run: ActionHandler<TContext, TParsedInput, TResult>
  schema: FormActionSchema<TInput, TParsedInput>
}

/**
 * What the object form keeps on the export's `definition` key, so a tool list
 * can describe it to a model and run it for a caller of its own. `invoke`
 * behaves exactly like the export, with the context passed in instead of the
 * request's: parse, then `run`, then `undefined` → `null`. A query runs in a
 * read-only transaction, so a `run` that writes fails instead of skipping the
 * approval `readOnly` lets a host skip.
 */
export interface QueryDefinition<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends DefinitionOptions {
  invoke: (input: unknown, context: TContext) => Promise<ActionValue<TResult>>
  readonly kind: "query"
  /**
   * What the query answers, if it has one; on a paged query, the whole page's.
   */
  readonly outputSchema?: OutputSchema
  /**
   * The bounds of `limit` and `offset` on a paged query, which its schema
   * already checks; absent on any other.
   */
  readonly paged?: PageLimits
  readonly readOnly: true
  run: ActionHandler<TContext, TParsedInput, TResult>
  schema: ActionSchema<TInput, TParsedInput>
}

/**
 * `QueryDefinition` for a write. A write always needs the user's approval:
 * `describe` parses the input as `invoke` would, then resolves to what
 * `describeChange` reads, or `null` without one.
 */
export interface ActionDefinition<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends ActionOptions<TContext, TInput, TParsedInput, TResult> {
  describe: (
    input: unknown,
    context: TContext
  ) => Promise<ChangeDescription | null>
  invoke: (input: unknown, context: TContext) => Promise<ActionValue<TResult>>
  readonly kind: "action"
  readonly readOnly: false
}

/**
 * `ActionDefinition` for a form write: `invoke` resolves to an `ActionResult`,
 * and `describe` throws a `FieldValidationError` for input the schema refuses.
 */
export interface FormActionDefinition<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
> extends FormActionOptions<TContext, TInput, TParsedInput, TResult> {
  describe: (
    input: unknown,
    context: TContext
  ) => Promise<ChangeDescription | null>
  invoke: (
    input: unknown,
    context: TContext
  ) => Promise<ActionResult<Awaited<TResult>>>
  readonly kind: "formAction"
  readonly readOnly: false
}

/**
 * An export built from the object form. The definition sits on its own key
 * because a function's `name` is read-only; the key is non-enumerable and
 * survives `"use server"` for the server code that imports the export.
 */
export type Defined<TFunction, TDefinition> = TFunction & {
  readonly definition: TDefinition
}

/**
 * A write definition built with a `describeChange`, typed as having one. A
 * tool list that must show every change before it runs (`@zeno-lib/ai`)
 * requires it.
 */
export type Described<TDefinition extends { describeChange?: unknown }> =
  TDefinition & {
    readonly describeChange: NonNullable<TDefinition["describeChange"]>
  }

/**
 * `defineAction(schema, handler)` returns the server action itself: an async
 * function that parses its argument, resolves the request context, then calls
 * `handler(db, input, context)`. A handler that resolves to `undefined`, such
 * as a Drizzle `findFirst` that matched no row, makes the action resolve to
 * `null`, because TanStack Query rejects a query whose function resolves to
 * `undefined`.
 *
 * `defineAction({ name, description, schema, run, describeChange })` returns
 * the same action, with an `ActionDefinition` on its `definition` key.
 */
export interface DefineAction<TContext extends ActionContext<unknown>> {
  <TInput, TParsedInput, TResult>(
    schema: ActionSchema<TInput, TParsedInput>,
    handler: ActionHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<ActionValue<TResult>>
  <TInput, TParsedInput, TResult>(
    options: ActionOptions<TContext, TInput, TParsedInput, TResult> & {
      describeChange: DescribeChange<TContext, TParsedInput>
    }
  ): Defined<
    (input: TInput) => Promise<ActionValue<TResult>>,
    Described<ActionDefinition<TContext, TInput, TParsedInput, TResult>>
  >
  <TInput, TParsedInput, TResult>(
    options: ActionOptions<TContext, TInput, TParsedInput, TResult>
  ): Defined<
    (input: TInput) => Promise<ActionValue<TResult>>,
    ActionDefinition<TContext, TInput, TParsedInput, TResult>
  >
}

/**
 * `defineAction` for a query. The object form,
 * `defineQuery({ name, description, schema, run })`, marks it read-only. A
 * paged query's type arguments, written out, need `paged`'s type after
 * `OutputSchema`: `true`, or `PageOptions` for bounds.
 */
export interface DefineQuery<TContext extends ActionContext<unknown>> {
  <TInput, TParsedInput, TResult>(
    schema: ActionSchema<TInput, TParsedInput>,
    handler: ActionHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<ActionValue<TResult>>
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
  action: TFunction,
  definition: TDefinition & { name: string }
): Defined<TFunction, TDefinition> {
  if (!DEFINITION_NAME.test(definition.name)) {
    throw new TypeError(
      `"${definition.name}" is not a valid definition name: use 1 to 64 letters, digits, "_" or "-"`
    )
  }
  return Object.defineProperty(action, "definition", {
    value: Object.freeze(definition),
  }) as Defined<TFunction, TDefinition>
}

// Parse, then resolve the context, then run: the order both the export and
// `invoke` follow.
function createRunner<
  TContext extends ActionContext<unknown>,
  TParsedInput,
  TResult,
>(
  schema: ActionSchema<unknown, TParsedInput>,
  handler: ActionHandler<TContext, TParsedInput, TResult>
) {
  return async (
    input: unknown,
    getContext: () => TContext | Promise<TContext>
  ): Promise<ActionValue<TResult>> => {
    const parsed = schema.parse(input)
    const context = await getContext()
    const result = await handler(context.db, parsed, context)

    return (result ?? null) as ActionValue<TResult>
  }
}

type AnySchema = ActionSchema<unknown, unknown> &
  FormActionSchema<unknown, unknown>

// The options only defineQuery takes.
interface QueryOnlyOptions {
  outputSchema?: OutputSchema
  paged?: true | PageOptions
}

type AnyOptions<TContext extends ActionContext<unknown>> = Omit<
  ActionOptions<TContext, unknown, unknown, unknown>,
  "schema"
> &
  QueryOnlyOptions & { schema: AnySchema }

type AnyHandler<TContext extends ActionContext<unknown>> = ActionHandler<
  TContext,
  unknown,
  unknown
>

// How a definition runs a call: parse, resolve the context, then run.
type Runner<TContext extends ActionContext<unknown>> = (
  input: unknown,
  getContext: () => TContext | Promise<TContext>
) => Promise<unknown>

// `run` with its page's `hasMore` turned `false` past `maxOffset`, whoever
// built the page.
const withMaxOffsetStop =
  <TContext extends ActionContext<unknown>>(
    run: AnyHandler<TContext>,
    limits: PageLimits
  ): AnyHandler<TContext> =>
  async (db, input, context) =>
    stopAtMaxOffset(await run(db, input, context), input as PageInput, limits)

// A query's options as the definition keeps them, with a paged query's page
// added to its schema, description, `outputSchema` and `run`.
function prepareQueryOptions<TContext extends ActionContext<unknown>>({
  outputSchema,
  paged: pagedOption,
  ...options
}: AnyOptions<TContext>) {
  const paged = pagedOption ? toPageLimits(pagedOption) : undefined
  if (!paged) {
    return { options, outputSchema, paged }
  }
  return {
    options: {
      ...options,
      // `defineQuery`'s types make a paged query's schema a Zod object.
      description: `${options.description} ${describePage(options.schema as ZodObject, paged)}`,
      run: withMaxOffsetStop(options.run, paged),
      schema: withPageSchema(options.name, options.schema, paged) as AnySchema,
    },
    outputSchema: outputSchema && pagedOutputSchemaOf(outputSchema),
    paged,
  }
}

// A write's definition, all but its `kind`, given how it runs and how
// `describe` parses its input. `describe` reads through `readOnlyContext`.
function toWriteDefinition<TContext extends ActionContext<unknown>>(
  options: AnyOptions<TContext>,
  run: Runner<TContext>,
  parse: (input: unknown) => unknown,
  readOnlyContext: (context: TContext) => TContext
) {
  const { describeChange } = options
  return {
    ...(describeChange ? { describeChange } : {}),
    describe: async (input: unknown, context: TContext) => {
      if (!describeChange) {
        return null
      }
      const parsed = await parse(input)
      const readOnly = readOnlyContext(context)
      return describeChange(readOnly.db, parsed, readOnly)
    },
    description: options.description,
    invoke: (input: unknown, context: TContext) => run(input, () => context),
    name: options.name,
    readOnly: false,
    run: options.run,
    schema: options.schema,
  }
}

/**
 * Binds `defineAction` to a request-context resolver. Deliberately not a
 * `"use server"` module: it only returns a function, and the app file that
 * exports the result is the one that carries the directive.
 *
 * Input is parsed before the context is resolved, so a malformed call fails
 * without a session round trip, and the handler never sees an unparsed value.
 * `readOnlyContext` gives a context's read-only twin, which `describe` reads
 * through.
 */
export function createDefineAction<TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>,
  readOnlyContext: (context: TContext) => TContext
): DefineAction<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext>
  ) => {
    if (handler) {
      const run = createRunner(schemaOrOptions as AnySchema, handler)
      return (input: unknown) => run(input, getContext)
    }
    const options = schemaOrOptions as AnyOptions<TContext>
    const run = createRunner(options.schema, options.run)
    return withDefinition((input: unknown) => run(input, getContext), {
      ...toWriteDefinition(
        options,
        run,
        (input) => options.schema.parse(input),
        readOnlyContext
      ),
      kind: "action",
    })
  }) as DefineAction<TContext>
}

/**
 * Binds `defineQuery` to a request-context resolver, as `createDefineAction`.
 * The object form runs every call through `readOnlyContext`.
 */
export function createDefineQuery<TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>,
  readOnlyContext: (context: TContext) => TContext
): DefineQuery<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext>
  ) => {
    if (handler) {
      const run = createRunner(schemaOrOptions as AnySchema, handler)
      return (input: unknown) => run(input, getContext)
    }
    const { options, outputSchema, paged } = prepareQueryOptions(
      schemaOrOptions as AnyOptions<TContext>
    )
    const run = createRunner(options.schema, options.run)
    return withDefinition(
      (input: unknown) =>
        run(input, async () => readOnlyContext(await getContext())),
      {
        description: options.description,
        invoke: (input: unknown, context: TContext) =>
          run(input, () => readOnlyContext(context)),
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
 * The schema `defineFormAction` needs: the Standard Schema `validate`, which
 * reports failures as issues with paths instead of throwing. Zod 4 schemas
 * satisfy it as they are.
 */
export interface FormActionSchema<TInput, TParsedInput> {
  readonly "~standard": {
    readonly types?:
      | { readonly input: TInput; readonly output: TParsedInput }
      | undefined
    readonly validate: (
      value: unknown
    ) =>
      | FormActionSchemaResult<TParsedInput>
      | Promise<FormActionSchemaResult<TParsedInput>>
  }
}

type FormActionSchemaResult<TParsedInput> =
  | { readonly value: TParsedInput; readonly issues?: undefined }
  | { readonly issues: readonly ActionIssue[] }

/**
 * `defineFormAction(schema, handler)` is `defineAction` for a form: the action
 * resolves to an `ActionResult` instead of throwing on invalid input, so field
 * errors survive Next.js's production redaction of thrown messages. The object
 * form puts a `FormActionDefinition` on the action's `definition` key.
 */
export interface DefineFormAction<TContext extends ActionContext<unknown>> {
  <TInput, TParsedInput, TResult>(
    schema: FormActionSchema<TInput, TParsedInput>,
    handler: ActionHandler<TContext, TParsedInput, TResult>
  ): (input: TInput) => Promise<ActionResult<Awaited<TResult>>>
  <TInput, TParsedInput, TResult>(
    options: FormActionOptions<TContext, TInput, TParsedInput, TResult> & {
      describeChange: DescribeChange<TContext, TParsedInput>
    }
  ): Defined<
    (input: TInput) => Promise<ActionResult<Awaited<TResult>>>,
    Described<FormActionDefinition<TContext, TInput, TParsedInput, TResult>>
  >
  <TInput, TParsedInput, TResult>(
    options: FormActionOptions<TContext, TInput, TParsedInput, TResult>
  ): Defined<
    (input: TInput) => Promise<ActionResult<Awaited<TResult>>>,
    FormActionDefinition<TContext, TInput, TParsedInput, TResult>
  >
}

/**
 * Binds `defineFormAction` to a request-context resolver. Same order as
 * `createDefineAction` (validate, then resolve the context, then run the
 * handler), but two failures come back as `{ ok: false, error }`: schema
 * issues, and a `FieldValidationError` thrown by the handler. Everything else
 * (an `UnauthenticatedError`, a database error) still throws.
 */
export function createDefineFormAction<TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>,
  readOnlyContext: (context: TContext) => TContext
): DefineFormAction<TContext> {
  return ((
    schemaOrOptions: AnySchema | AnyOptions<TContext>,
    handler?: AnyHandler<TContext>
  ) => {
    if (handler) {
      const run = createFormRunner(schemaOrOptions as AnySchema, handler)
      return (input: unknown) => run(input, getContext)
    }
    const options = schemaOrOptions as AnyOptions<TContext>
    const run = createFormRunner(options.schema, options.run)
    return withDefinition((input: unknown) => run(input, getContext), {
      ...toWriteDefinition(
        options,
        run,
        (input) => parseFormInput(options.schema, input),
        readOnlyContext
      ),
      kind: "formAction",
    })
  }) as DefineFormAction<TContext>
}

// How a form action's `describe` parses its input: the schema's issues throw
// a `FieldValidationError`.
async function parseFormInput(schema: AnySchema, input: unknown) {
  const parsed = await schema["~standard"].validate(input)
  if (parsed.issues) {
    const { fieldErrors, formErrors } = toActionError(parsed.issues)
    throw new FieldValidationError(fieldErrors, { formErrors })
  }
  return parsed.value
}

function createFormRunner<
  TContext extends ActionContext<unknown>,
  TParsedInput,
  TResult,
>(
  schema: FormActionSchema<unknown, TParsedInput>,
  handler: ActionHandler<TContext, TParsedInput, TResult>
) {
  return async (
    input: unknown,
    getContext: () => TContext | Promise<TContext>
  ): Promise<ActionResult<Awaited<TResult>>> => {
    const parsed = await schema["~standard"].validate(input)
    if (parsed.issues) {
      return { error: toActionError(parsed.issues), ok: false }
    }
    const context = await getContext()

    try {
      return {
        data: await handler(context.db, parsed.value, context),
        ok: true,
      }
    } catch (error) {
      if (error instanceof FieldValidationError) {
        return { error: error.toActionError(), ok: false }
      }
      throw error
    }
  }
}
