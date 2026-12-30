// The types the callers of a query with `defaultFields` see: what the export
// and a tool take as `fields`, and the output each gets back for them.
import type { DefinitionValue, OutputSchemaInput } from "../definitions.ts"
import type { Page } from "../pages.ts"
import type { FieldPath, FieldShape, Nested, NestedShape } from "./shape.ts"

type Head<TPath> = TPath extends `${infer THead}.${string}` ? THead : TPath

type Tail<TPath, THead extends string> = TPath extends `${THead}.${infer TRest}`
  ? TRest
  : never

/** What a caller passes as `fields`: paths, or `"all"` for every field. */
export type AskedFields<TShape> = readonly FieldPath<TShape>[] | "all"

// The type of the field `TKey` in each record type of `TRecord` that has it.
type ValueIn<TRecord, TKey> = TRecord extends unknown
  ? TKey extends keyof TRecord
    ? TRecord[TKey]
    : never
  : never

// The type of the field `TKey` in the record `run` resolves to, or what the
// field's schema takes when `run`'s type has no such field.
type RunValue<TRecord, TShape, TKey extends keyof TShape> = [
  ValueIn<TRecord, TKey>,
] extends [never]
  ? OutputSchemaInput<TShape[TKey]>
  : ValueIn<TRecord, TKey>

// The type of a list's rows.
type RowOf<TList> = TList extends readonly (infer TRow)[] ? TRow : never

// The type of a page's items.
type ItemOf<TPage> = TPage extends { readonly items: infer TItems }
  ? RowOf<TItems>
  : never

// The paths under the field `TKey` that `TPaths` names: all of them when it
// names the field whole.
type PathsUnder<TPaths extends string, TKey extends string, TNested> =
  Tail<TPaths, TKey> | (TKey extends TPaths ? FieldPath<TNested> : never)

// One field of the output, from `run`'s value for it: a list as an array of its
// records, a record or `null`, and any other field as `run` resolves to it.
type OutputField<TValue, TField, TSure extends string, TMaybe extends string> =
  TField extends Nested<"list", infer TNested>
    ? Picked<RowOf<TValue>, TNested, TSure, TMaybe>[]
    : TField extends Nested<"record", infer TNested>
      ?
          | Picked<NonNullable<TValue>, TNested, TSure, TMaybe>
          | (null extends TValue ? null : never)
      : Exclude<TValue, undefined>

// One object type, which an editor shows as it is rather than by this name.
type Flat<TObject> = { [TKey in keyof TObject]: TObject[TKey] } & unknown

// The keys of `TFields` that `TSure` names, and as optional those that only
// `TMaybe` does.
type OnlyKeys<TFields, TSure, TMaybe> = Flat<
  { [TKey in keyof TFields & TSure]: TFields[TKey] } & {
    [TKey in Exclude<keyof TFields & TMaybe, TSure>]?: TFields[TKey]
  }
>

// A record of the output, from the record `run` resolves to: its `id` and the
// fields of the paths that `TSure` names, and as optional those of `TMaybe`.
type Picked<
  TRecord,
  TShape,
  TSure extends string,
  TMaybe extends string,
> = OnlyKeys<
  {
    [TKey in keyof TShape & string]: OutputField<
      RunValue<TRecord, TShape, TKey>,
      TShape[TKey],
      PathsUnder<TSure, TKey, NestedShape<TShape[TKey]>>,
      PathsUnder<TMaybe, TKey, NestedShape<TShape[TKey]>>
    >
  },
  "id" | Head<TSure>,
  Head<TMaybe>
>

type IsUnion<TType, TAll = TType> = TType extends unknown
  ? [TAll] extends [TType]
    ? false
    : true
  : never

// The paths a list surely asks for: each item that is one path. An item that
// may be one path or another is not sure, and no item of a list whose length
// TypeScript doesn't know is.
type SureItems<TList extends readonly unknown[]> =
  number extends TList["length"]
    ? never
    : {
        [TIndex in keyof TList]: true extends IsUnion<TList[TIndex]>
          ? never
          : TList[TIndex]
      }[number]

// The paths a `fields` value may ask for: its defaults without one, every path
// for "all", else what the list may hold.
type MaybePaths<TFields, TDefaultPath, TAll> = TFields extends undefined
  ? TDefaultPath
  : TFields extends "all"
    ? TAll
    : TFields extends readonly (infer TPath)[]
      ? TPath
      : never

// The paths a `fields` value surely asks for: all it may ask for, unless it is
// a list.
type SurePaths<TFields, TDefaultPath, TAll> = TFields extends readonly unknown[]
  ? SureItems<TFields>
  : MaybePaths<TFields, TDefaultPath, TAll>

// A record of the output for `fields` as `TFields`, from `run`'s record.
type PickedFor<TRecord, TShape, TDefaultPath, TFields> = Picked<
  TRecord,
  TShape,
  SurePaths<TFields, TDefaultPath, FieldPath<TShape>> & string,
  MaybePaths<TFields, TDefaultPath, FieldPath<TShape>> & string
>

/**
 * What a query with `defaultFields` answers to `fields` as `TFields`: a record
 * of its `id` and the fields asked for, each as `run` resolves to it, or `null`
 * when `run` may resolve to none. Each value of `TFields` gives its own output,
 * and paths of unknown length make every field but `id` optional.
 */
export type FieldsOutput<TResult, TShape, TDefaultPath, TFields> =
  TFields extends unknown
    ?
        | PickedFor<NonNullable<TResult>, TShape, TDefaultPath, TFields>
        | (null extends DefinitionValue<TResult> ? null : never)
    : never

// A field of `AgentOutput`, given your own code's value for it.
type AgentField<TValue, TField> =
  TField extends Nested<"list", infer TNested>
    ? Page<AgentOutput<RowOf<TValue>, TNested>>
    : TField extends Nested<"record", infer TNested>
      ? AgentOutput<TValue, TNested>
      : TValue

/**
 * What an agent gets where your own code gets `TOutput`: the same, with each
 * list as a page of its first rows.
 */
export type AgentOutput<TOutput, TShape> = {
  [TKey in keyof TOutput]: AgentField<
    TOutput[TKey],
    TShape[TKey & keyof TShape]
  >
}

/** `FieldsOutput` of a paged query: a page of the records asked for. */
export type PagedFieldsOutput<TResult, TShape, TDefaultPath, TFields> =
  TFields extends unknown
    ? Page<PickedFor<ItemOf<TResult>, TShape, TDefaultPath, TFields>>
    : never

/**
 * Maps `fields` to its `output`, the `FieldsOutput` for that value, so a
 * caller that only has the export's type computes the output as the export
 * does.
 */
export interface OutputByFields<TResult, TShape, TDefaultPath> {
  readonly fields: unknown
  readonly output: FieldsOutput<TResult, TShape, TDefaultPath, this["fields"]>
}

/** `OutputByFields` of a paged query. */
export interface PagedOutputByFields<TResult, TShape, TDefaultPath> {
  readonly fields: unknown
  readonly output: PagedFieldsOutput<
    TResult,
    TShape,
    TDefaultPath,
    this["fields"]
  >
}

/**
 * What the export of a query with `defaultFields` carries as `"~fields"`, as a
 * type only, so `@zeno-lib/query`'s caller narrows the output by `fields` too.
 * The caller reads these two keys, and those of `OutputByFields`, by name:
 * change them with it.
 */
export interface FieldsMarker<
  TOutputByFields extends {
    readonly fields: unknown
    readonly output: unknown
  },
  TShape,
> {
  readonly outputByFields: TOutputByFields
  readonly paths: FieldPath<TShape>
}

/**
 * The export of a query with `defaultFields`: `id` and the fields `fields`
 * names, its defaults without, each as `run` resolves to it, and every row of
 * each list.
 */
export interface FieldsQueryExport<
  TInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends string,
> {
  readonly "~fields"?: FieldsMarker<
    OutputByFields<TResult, TShape, TDefaultPath>,
    TShape
  >
  <const TFields extends AskedFields<TShape> | undefined = undefined>(
    input: TInput & FieldsKey<TFields>
  ): Promise<FieldsOutput<TResult, TShape, TDefaultPath, TFields>>
}

/** `FieldsQueryExport` of a paged query, which answers a page. */
export interface PagedFieldsQueryExport<
  TInput,
  TResult,
  TShape extends FieldShape,
  TDefaultPath extends string,
> {
  readonly "~fields"?: FieldsMarker<
    PagedOutputByFields<TResult, TShape, TDefaultPath>,
    TShape
  >
  <const TFields extends AskedFields<TShape> | undefined = undefined>(
    input: TInput & FieldsKey<TFields>
  ): Promise<PagedFieldsOutput<TResult, TShape, TDefaultPath, TFields>>
}

/**
 * `fields` as a call gives it, or leaves it out. TypeScript drops `undefined`
 * from what an optional key infers, which would type
 * `fields: wide ? ["debts"] : undefined` as if `debts` always came back.
 */
export type FieldsKey<TFields> =
  { readonly fields: TFields } | { readonly fields?: undefined }

/** What the input of a query with `defaultFields` adds to its own schema's. */
export interface FieldsInput<TShape> {
  readonly fields?: AskedFields<TShape> | null
}
