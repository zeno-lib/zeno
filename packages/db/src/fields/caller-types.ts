// The types the callers of a query with `defaultFields` see: what the export
// and a tool take as `fields`, and the output each gets back for them.
import type { OutputSchemaInput } from "../define-action.ts"
import type { Page } from "../pages.ts"
import type { FieldPath, FieldShape, Nested, NestedShape } from "./shape.ts"

type Head<TPath> = TPath extends `${infer THead}.${string}` ? THead : TPath

type Tail<TPath, THead extends string> = TPath extends `${THead}.${infer TRest}`
  ? TRest
  : never

/** What a caller passes as `fields`: paths, or `"all"` for every field. */
export type AskedFields<TShape> = readonly FieldPath<TShape>[] | "all"

// The type `run`'s record gives the field `TKey`, from each record type it
// may resolve to that has the key: `never` where none has it.
type RunValue<TRecord, TKey> = TRecord extends unknown
  ? TKey extends keyof TRecord
    ? TRecord[TKey]
    : never
  : never

// The items of a list or a page, as `run` resolves to them.
type RunItem<TList> = TList extends { readonly items: readonly (infer TItem)[] }
  ? TItem
  : never

// The paths under the field `TKey` that `TPaths` names: all of them when it
// names the field whole.
type PathsUnder<TPaths extends string, TKey extends string, TNested> =
  | Tail<TPaths, TKey>
  | (TKey extends TPaths ? FieldPath<TNested> : never)

// One field of the output, from `run`'s value for it: a list as a page of its
// records, a record or `null`, and any other field as `run` resolves to it.
// Where `run`'s type has no such field, it is what the field's schema takes.
type OutputField<TValue, TField, TSure extends string, TMaybe extends string> =
  TField extends Nested<"list", infer TNested>
    ? Page<Picked<RunItem<TValue>, TNested, TSure, TMaybe>>
    : TField extends Nested<"record", infer TNested>
      ?
          | Picked<Exclude<TValue, null | undefined>, TNested, TSure, TMaybe>
          | ([TValue] extends [never]
              ? null
              : null extends TValue
                ? null
                : never)
      : [TValue] extends [never]
        ? OutputSchemaInput<TField>
        : Exclude<TValue, undefined>

type PickedField<
  TRecord,
  TShape,
  TKey extends keyof TShape & string,
  TSure extends string,
  TMaybe extends string,
> = OutputField<
  RunValue<TRecord, TKey>,
  TShape[TKey],
  PathsUnder<TSure, TKey, NestedShape<TShape[TKey]>>,
  PathsUnder<TMaybe, TKey, NestedShape<TShape[TKey]>>
>

// One object type, which an editor shows as it is rather than by this name.
type Flat<TObject> = { [TKey in keyof TObject]: TObject[TKey] } & unknown

// A record of the output, from the record `run` resolves to: its `id`, each
// field `TSure` names (or names a path under), and as optional each other
// field `TMaybe` names.
type Picked<
  TRecord,
  TShape,
  TSure extends string,
  TMaybe extends string,
> = Flat<
  {
    -readonly [TKey in keyof TShape & string as TKey extends "id" | Head<TSure>
      ? TKey
      : never]: PickedField<TRecord, TShape, TKey, TSure, TMaybe>
  } & {
    -readonly [TKey in keyof TShape & string as TKey extends "id" | Head<TSure>
      ? never
      : TKey extends Head<TMaybe>
        ? TKey
        : never]?: PickedField<TRecord, TShape, TKey, TSure, TMaybe>
  }
>

type IsUnion<TType, TAll = TType> = TType extends unknown
  ? [TAll] extends [TType]
    ? false
    : true
  : never

// The paths a `fields` value surely asks for: its defaults without one, every
// path for "all", and each item of a list that is one path. An item that may
// be one path or another is not sure, and no item of a list whose length
// TypeScript doesn't know is.
type SurePaths<TFields, TDefaultPath, TAll> = TFields extends undefined
  ? TDefaultPath
  : TFields extends "all"
    ? TAll
    : TFields extends readonly unknown[]
      ? number extends TFields["length"]
        ? never
        : {
            [TIndex in keyof TFields]: true extends IsUnion<TFields[TIndex]>
              ? never
              : TFields[TIndex]
          }[number]
      : never

// The paths a `fields` value may ask for.
type MaybePaths<TFields, TDefaultPath, TAll> = TFields extends undefined
  ? TDefaultPath
  : TFields extends "all"
    ? TAll
    : TFields extends readonly (infer TPath)[]
      ? TPath
      : never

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
        | PickedFor<
            Exclude<TResult, null | undefined>,
            TShape,
            TDefaultPath,
            TFields
          >
        | (null extends TResult
            ? null
            : undefined extends TResult
              ? null
              : never)
    : never

/** `FieldsOutput` of a paged query: a page of the records asked for. */
export type PagedFieldsOutput<TResult, TShape, TDefaultPath, TFields> =
  TFields extends unknown
    ? Page<PickedFor<RunItem<TResult>, TShape, TDefaultPath, TFields>>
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
 * names, its defaults without, each as `run` resolves to it. `rows: "all"`
 * loads every row of each list asked for, instead of its first ones.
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
    input: TInput & FieldsKey<TFields> & { readonly rows?: "all" }
  ): Promise<FieldsOutput<TResult, TShape, TDefaultPath, TFields>>
}

/**
 * `FieldsQueryExport` of a paged query, which answers a page and takes no
 * `rows`: every row is for a form that edits one record.
 */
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
  | { readonly fields: TFields }
  | { readonly fields?: undefined }

/** What the input of a query with `defaultFields` adds to its own schema's. */
export interface FieldsInput<TShape> {
  readonly fields?: AskedFields<TShape> | null
}
