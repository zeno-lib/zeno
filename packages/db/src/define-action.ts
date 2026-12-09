import type { core, ZodNullable, ZodObject, ZodType } from "zod"
import type { ActionIssue, ActionResult } from "./action-result.ts"
import { FieldValidationError, toActionError } from "./action-result.ts"
import type {
  FieldsInput,
  FieldsOutput,
  FieldsQueryExport,
  PagedFieldsOutput,
  PagedFieldsQueryExport,
} from "./fields/caller-types.ts"
import type { RunRecord } from "./fields/output.ts"
import { pickOutput, pickPage } from "./fields/output.ts"
import {
  describeLists,
  toolFieldsOutputSchema,
  withFieldsAndRowsSchema,
  withFieldsSchema,
} from "./fields/schemas.ts"
import type { Selection } from "./fields/selection.ts"
import type { FieldPath, FieldShape } from "./fields/shape.ts"
import type { FieldsSpec } from "./fields/spec.ts"
import { toFieldsSpec } from "./fields/spec.ts"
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
 * The JSON `run`'s result must make: what `TOutputSchema`, or a field's schema
 * in it, takes. `unknown` for a schema typed only by its output, such as
 * `z.ZodType<Post>`.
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
export type SerializesTo<TJson, TDepth extends 0[] = []> = unknown extends TJson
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
 * A query's input beside `limit` and `offset`, or `fields`. Zod types an empty
 * object as `Record<string, never>`, so here it is `{}`.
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
 * What `run` receives on a query with `defaultFields`: `TParsedInput`, the
 * parsed input with a paged query's `limit` and `offset`, and `fields`, what
 * the caller asked for.
 */
export type FieldsRunInput<TParsedInput, TShape> = TParsedInput & {
  readonly fields: Selection<TShape>
}

/**
 * The `definition` of a query with `defaultFields`: its input takes `fields`
 * (never `rows`, which only the export takes), its `run` and `invoke` answer
 * with any of the fields, each as the query's own `run` resolves to it, and it
 * keeps `defaultFields` and the `outputSchema` its tool shows.
 */
export type FieldsQueryDefinition<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends FieldPath<TShape>,
> = QueryDefinition<
  TContext,
  OwnInput<TInput> & FieldsInput<TShape>,
  FieldsRunInput<OwnInput<TParsedInput>, TShape>,
  // Its input is `unknown`, so any field but `id` may be missing.
  FieldsOutput<TResult, TShape, TDefaultPath, readonly FieldPath<TShape>[]>
> & {
  readonly defaultFields: readonly TDefaultPath[]
  readonly outputSchema: OutputSchema
}

/**
 * `FieldsQueryDefinition` of a paged query: its input also takes `limit` and
 * `offset`, it answers a page, and it holds the bounds.
 */
export type PagedFieldsQueryDefinition<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends FieldPath<TShape>,
> = QueryDefinition<
  TContext,
  OwnInput<TInput> & Partial<PageInput> & FieldsInput<TShape>,
  FieldsRunInput<OwnInput<TParsedInput> & PageInput, TShape>,
  // Its input is `unknown`, so any field but `id` may be missing.
  PagedFieldsOutput<TResult, TShape, TDefaultPath, readonly FieldPath<TShape>[]>
> & {
  readonly defaultFields: readonly TDefaultPath[]
  readonly outputSchema: OutputSchema
  readonly paged: PageLimits
}

// Whether the query has `defaultFields`.
type HasDefaultFields<TDefaultFields> = [TDefaultFields] extends [undefined]
  ? false
  : true

/**
 * The fields of the Zod object `TSchema` declares: its own, or those of the
 * object inside `.nullable()`. `never` for any other schema.
 */
export type ObjectShapeOf<TSchema> =
  TSchema extends ZodObject<infer TShape, core.$ZodObjectConfig>
    ? TShape
    : TSchema extends ZodNullable<
          ZodObject<infer TShape, core.$ZodObjectConfig>
        >
      ? TShape
      : never

/**
 * The fields of a query with `defaultFields` (as `TDefaultFields`): those of
 * its `outputSchema`'s Zod object. `never` on any other query.
 */
export type FieldShapeOf<TSchema, TDefaultFields> =
  HasDefaultFields<TDefaultFields> extends true
    ? ObjectShapeOf<TSchema> extends infer TShape extends FieldShape
      ? TShape
      : never
    : never

/** The paths `defaultFields` (as `TDefaultFields`) names. */
export type DefaultPathOf<TDefaultFields> =
  TDefaultFields extends readonly (infer TPath extends string)[] ? TPath : never

// Why a query with `defaultFields` refuses its `outputSchema`, or `unknown`
// when it takes it: a Zod object, or one made `.nullable()` unless the query
// is paged, with an `id`.
type PickableSchema<TSchema, TPaged extends boolean> = [
  TPaged extends true
    ? TSchema extends ZodObject
      ? ObjectShapeOf<TSchema>
      : never
    : ObjectShapeOf<TSchema>,
] extends [infer TShape]
  ? [TShape] extends [never]
    ? TPaged extends true
      ? "a paged query with defaultFields describes one item in outputSchema: a Zod object"
      : "a query with defaultFields picks from its outputSchema: a Zod object, or one made .nullable()"
    : "id" extends keyof TShape
      ? unknown
      : "a query with defaultFields needs an id in its outputSchema: ids always come back"
  : never

/**
 * Why TypeScript refuses the schema of a query with `defaultFields` that takes
 * `fields` or `rows`.
 */
type FieldsOrRowsInSchema =
  "a query with defaultFields adds fields and rows to its schema, which can't hold them already"

/**
 * The schema of a query with `defaultFields`: a Zod object without `fields` or
 * `rows`, since the query adds both. It names only its `shape`, as
 * `PagedQuerySchema` does, so a helper that spreads a query's options keeps the
 * query's own input and output types.
 */
interface FieldsQuerySchema {
  readonly shape: {
    readonly [key: string]: unknown
    readonly fields?: FieldsOrRowsInSchema
    readonly rows?: FieldsOrRowsInSchema
  }
}

/**
 * What an object form query's `run` receives: the parsed input, `limit` and
 * `offset` on a paged query, and `fields` on a query with `defaultFields`.
 */
export type QueryRunInput<TParsedInput, TShape, TPaged extends boolean> = [
  TShape,
] extends [never]
  ? TPaged extends true
    ? TParsedInput & PageInput
    : TParsedInput
  : FieldsRunInput<
      TParsedInput & (TPaged extends true ? PageInput : unknown),
      TShape
    >

/**
 * What an object form query's `run` may resolve to: the records its fields
 * describe, or `null` too when its `outputSchema` is `.nullable()`, or what
 * its `outputSchema` takes (`RunResultFor`), and on a paged query a page of
 * them.
 */
export type QueryRunResult<TJson, TShape, TPaged extends boolean> = [
  TShape,
] extends [never]
  ? TPaged extends true
    ? Page<RunResultFor<TJson>>
    : RunResultFor<TJson>
  : TPaged extends true
    ? Page<RunRecord<TShape>>
    : RunRecord<TShape> | (null extends TJson ? null | undefined : never)

/**
 * The object form of `defineQuery`. `outputSchema`, optional, is what the query
 * answers; on a paged query it is one item's, and `paged` adds `limit` and
 * `offset` to `schema`.
 *
 * `defaultFields` lets each caller pick the fields of `outputSchema` it gets,
 * and names those it gets without picking. `run` receives the pick as `fields`,
 * a `Selection`, so it loads only that.
 */
export type QueryOptions<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TOutputSchema = OutputSchema,
  TPagedOption extends true | PageOptions | undefined = undefined,
  TDefaultFields = undefined,
> = DefinitionOptions &
  PagedKey<TPagedOption> & {
    defaultFields?: TDefaultFields
    outputSchema?: TOutputSchema
    run: QueryRun<
      TContext,
      QueryRunInput<
        TParsedInput,
        FieldShapeOf<TOutputSchema, TDefaultFields>,
        IsPaged<TPagedOption>
      >,
      TResult
    >
    // A paged query's schema, or one with `defaultFields`, must also be a Zod
    // object without the keys its query adds; any other query takes any
    // Standard Schema with a `parse`.
    schema: ActionSchema<TInput, TParsedInput> &
      (true extends IsPaged<TPagedOption> ? PagedQuerySchema : unknown) &
      (true extends HasDefaultFields<TDefaultFields>
        ? FieldsQuerySchema
        : unknown)
  } & (HasDefaultFields<TDefaultFields> extends true
    ? {
        outputSchema: TOutputSchema &
          PickableSchema<NoInfer<TOutputSchema>, IsPaged<TPagedOption>>
      }
    : unknown)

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

/**
 * What `defineQuery`'s object form returns for a query that isn't paged and
 * has no `defaultFields`.
 */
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
 * What `defineQuery`'s object form returns for a paged query without
 * `defaultFields`. Its definition holds the bounds.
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

/**
 * What `defineQuery`'s object form returns for a query with `defaultFields`
 * that isn't paged: `TShape` holds the fields the caller may pick, and
 * `TDefaultPath` those it returns when the caller doesn't say.
 */
export type DefinedFieldsQuery<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends string,
> = Defined<
  FieldsQueryExport<OwnInput<TInput>, TResult, TShape, TDefaultPath>,
  FieldsQueryDefinition<
    TContext,
    TInput,
    TParsedInput,
    TResult,
    TShape,
    TDefaultPath & FieldPath<TShape>
  >
>

/**
 * What `defineQuery`'s object form returns for a paged query with
 * `defaultFields`: its export also takes `limit` and `offset`, and its
 * definition holds the bounds.
 */
export type DefinedPagedFieldsQuery<
  TContext extends ActionContext<unknown>,
  TInput,
  TParsedInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends string,
> = Defined<
  PagedFieldsQueryExport<
    OwnInput<TInput> & Partial<PageInput>,
    TResult,
    TShape,
    TDefaultPath
  >,
  PagedFieldsQueryDefinition<
    TContext,
    TInput,
    TParsedInput,
    TResult,
    TShape,
    TDefaultPath & FieldPath<TShape>
  >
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
 * behaves like the export, with the context passed in instead of the
 * request's: parse, then `run`, then `undefined` → `null`. Only the export of
 * a query with `defaultFields` takes `rows`, so `invoke` answers each list's
 * first rows. A query runs in a read-only transaction, so a `run` that writes
 * fails instead of skipping the approval `readOnly` lets a host skip.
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
   * On a query with `defaultFields`, the one its tool shows, with every field
   * but `id` optional.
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
      FieldShapeOf<TOutputSchema, TDefaultFields>,
      IsPaged<TPagedOption>
    >,
    TOutputSchema extends OutputSchema = OutputSchema,
    TPagedOption extends true | PageOptions | undefined = undefined,
    // The tuple itself, so `[]` turns picking on too.
    const TDefaultFields extends
      | readonly FieldPath<ObjectShapeOf<TOutputSchema>>[]
      | undefined = undefined,
  >(
    options: QueryOptions<
      TContext,
      TInput,
      TParsedInput,
      TResult,
      TOutputSchema,
      TPagedOption,
      TDefaultFields
    >
  ): [FieldShapeOf<TOutputSchema, TDefaultFields>] extends [never]
    ? IsPaged<TPagedOption> extends true
      ? DefinedPagedQuery<TContext, TInput, TParsedInput, TResult>
      : DefinedQuery<TContext, TInput, TParsedInput, TResult>
    : IsPaged<TPagedOption> extends true
      ? DefinedPagedFieldsQuery<
          TContext,
          TInput,
          TParsedInput,
          TResult,
          FieldShapeOf<TOutputSchema, TDefaultFields>,
          DefaultPathOf<TDefaultFields>
        >
      : DefinedFieldsQuery<
          TContext,
          TInput,
          TParsedInput,
          TResult,
          FieldShapeOf<TOutputSchema, TDefaultFields>,
          DefaultPathOf<TDefaultFields>
        >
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
  defaultFields?: readonly string[]
  outputSchema?: OutputSchema
  paged?: true | PageOptions
}

type AnyOptions<TContext extends ActionContext<unknown>> = Omit<
  ActionOptions<TContext, unknown, unknown, unknown>,
  "schema"
> &
  QueryOnlyOptions & { schema: AnySchema }

// Every option but those only a query takes.
type SharedOptions<TContext extends ActionContext<unknown>> = Omit<
  AnyOptions<TContext>,
  keyof QueryOnlyOptions
>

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

// `run` on a query with `defaultFields`: the query's own, then `pick` keeps
// only what the caller asked for.
const withPick =
  <TContext extends ActionContext<unknown>>(
    run: AnyHandler<TContext>,
    spec: FieldsSpec,
    pick: typeof pickOutput | typeof pickPage
  ): AnyHandler<TContext> =>
  async (db, input, context) => {
    const result = await run(db, input, context)
    const { fields } = input as { readonly fields: Selection<FieldShape> }
    return pick(spec, fields, result)
  }

// The tool's options of a query with `defaultFields`, built on `query`: its
// schema takes `fields`, its description gives each list's limit, and `run`
// answers what `pick` keeps.
function fieldsOptions<TContext extends ActionContext<unknown>>(
  query: SharedOptions<TContext>,
  spec: FieldsSpec,
  pick: typeof pickOutput | typeof pickPage
) {
  const lists = describeLists(spec)
  return {
    ...query,
    description: lists ? `${query.description} ${lists}` : query.description,
    run: withPick(query.run, spec, pick),
    schema: withFieldsSchema(query.schema, spec) as AnySchema,
  }
}

// A query with `defaultFields` that isn't paged: its export's schema takes
// `rows` too, for a form.
function prepareFields<TContext extends ActionContext<unknown>>(
  query: SharedOptions<TContext>,
  spec: FieldsSpec
) {
  // Before the tool's, so a schema holding `fields` throws naming both keys.
  const exportSchema = withFieldsAndRowsSchema(query.schema, spec) as AnySchema
  return {
    exportSchema,
    options: fieldsOptions(query, spec, pickOutput),
    outputSchema: toolFieldsOutputSchema(spec),
    paged: undefined,
    spec,
  }
}

// A paged query with `defaultFields`, built on `query`, which has the page: its
// export takes the tool's schema, and its `outputSchema` is a page of records.
function preparePagedFields<TContext extends ActionContext<unknown>>(
  query: SharedOptions<TContext>,
  paged: PageLimits,
  spec: FieldsSpec
) {
  const options = fieldsOptions(query, spec, pickPage)
  return {
    exportSchema: options.schema,
    options,
    outputSchema: pagedOutputSchemaOf(toolFieldsOutputSchema(spec)),
    paged,
    spec,
  }
}

// A query's options as the definition keeps them, and the schema the export
// parses with: a paged query's page, then a query's `defaultFields`, add to its
// schema, description, `outputSchema` and `run`.
function prepareQueryOptions<TContext extends ActionContext<unknown>>({
  defaultFields,
  outputSchema,
  paged: pagedOption,
  ...options
}: AnyOptions<TContext>) {
  const paged = pagedOption ? toPageLimits(pagedOption) : undefined
  // The page first: `fields` ends the schema in a transform, which can't be
  // extended.
  const query = paged
    ? {
        ...options,
        // `defineQuery`'s types make a paged query's schema a Zod object.
        description: `${options.description} ${describePage(options.schema as ZodObject, paged)}`,
        run: withMaxOffsetStop(options.run, paged),
        schema: withPageSchema(
          options.name,
          options.schema,
          paged
        ) as AnySchema,
      }
    : options
  if (defaultFields !== undefined) {
    // `defineQuery`'s types require an `outputSchema` with `defaultFields`.
    const spec = toFieldsSpec(
      options.name,
      outputSchema as OutputSchema,
      defaultFields
    )
    return paged
      ? preparePagedFields(query, paged, spec)
      : prepareFields(query, spec)
  }
  return {
    exportSchema: query.schema,
    options: query,
    outputSchema:
      outputSchema && paged ? pagedOutputSchemaOf(outputSchema) : outputSchema,
    paged,
    spec: undefined,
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
    const { exportSchema, options, outputSchema, paged, spec } =
      prepareQueryOptions(schemaOrOptions as AnyOptions<TContext>)
    const run = createRunner(options.schema, options.run)
    const exportRun =
      exportSchema === options.schema
        ? run
        : createRunner(exportSchema, options.run)
    return withDefinition(
      (input: unknown) =>
        exportRun(input, async () => readOnlyContext(await getContext())),
      {
        ...(spec ? { defaultFields: spec.defaultFields } : {}),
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
