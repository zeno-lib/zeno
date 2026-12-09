// The fields a query can return, declared with `list()` and `record()`.
// Only `@zeno-lib/db/next` reaches this folder, so it may load Zod.
import * as z from "zod"
import type { OutputSchema } from "../define-action.ts"
import { pageSchemaOf } from "../page-schemas.ts"

/** A field's Zod schema, of its value as JSON, as `outputSchema` is. */
export type FieldSchema = OutputSchema

// A key only the types have, on what `list()` and `record()` return, with the
// fields of their rows. At runtime, `nestedSpecs` knows them.
declare const nested: unique symbol

/** What `list()` and `record()` add to the type of the schema they return. */
export interface Nested<TKind extends "list" | "record", TShape> {
  readonly [nested]: { readonly kind: TKind; readonly shape: TShape }
}

/** A list inside a record: `list()`'s schema of `{ items, total, hasMore }`. */
export type ListField<TShape extends FieldShape = FieldShape> = z.ZodObject<
  {
    hasMore: z.ZodBoolean
    items: z.ZodArray<z.ZodObject<TShape, z.core.$strip>>
    total: z.ZodInt
  },
  z.core.$strip
> &
  Nested<"list", TShape>

/** A single related record: `record()`, the Zod schema of it or of `null`. */
export type RecordField<TShape extends FieldShape = FieldShape> = z.ZodNullable<
  z.ZodObject<TShape, z.core.$strip>
> &
  Nested<"record", TShape>

/**
 * What a query can return: its `id`, which always comes back, and its other
 * fields, each a Zod schema, a `list()` or a `record()`.
 */
export interface FieldShape {
  readonly id: FieldSchema
  readonly [name: string]: FieldSchema
}

/** The fields of a shape as the code that checks them sees it, by name. */
export type AnyShape = Readonly<Record<string, FieldSchema>>

/** What `list()` keeps: how many rows the list answers, and their fields. */
export interface ListSpec {
  readonly kind: "list"
  readonly limit: number
  readonly shape: AnyShape
}

/** What `record()` keeps of a record: its fields. */
export interface RecordSpec {
  readonly kind: "record"
  readonly shape: AnyShape
}

// What `list()` and `record()` keep of each schema, found from the copies
// `.describe()`, `.meta()` and `.refine()` make too. Typed `object`: Zod's own
// entry type is too deep for TypeScript once an entry holds schemas.
const nestedSpecs = z.registry<object>()

const DEFAULT_LIST_LIMIT = 50

/** The schema of a list's output, `{ items, total, hasMore }`, of `item`s. */
export const listSchemaOf = <TItem extends z.ZodType>(item: TItem) =>
  pageSchemaOf(item, {
    hasMore: "Whether the list holds more rows than these",
    total: "How many rows the list holds in all",
  })

/**
 * A list inside a record, such as a property's debts: its first `limit` rows,
 * 50 by default, or every row for `rows: "all"`, with `total` and `hasMore`.
 */
export function list<TShape extends FieldShape>(
  shape: TShape,
  options: { readonly limit?: number } = {}
): ListField<TShape> {
  const limit = options.limit ?? DEFAULT_LIST_LIMIT
  const schema = listSchemaOf(z.object(shape as AnyShape))
  nestedSpecs.add(schema, { kind: "list", limit, shape })
  return schema as unknown as ListField<TShape>
}

/**
 * A single related record, such as an organisation's investor, with fields of
 * its own: the Zod schema of it, or of `null` when there is none.
 */
export function record<TShape extends FieldShape>(
  shape: TShape
): RecordField<TShape> {
  const schema = z.object(shape as AnyShape).nullable()
  nestedSpecs.add(schema, { kind: "record", shape })
  return schema as unknown as RecordField<TShape>
}

/** The fields of a `list()`'s rows or of a `record()`, else `never`. */
export type NestedShape<TField> =
  TField extends Nested<"list" | "record", infer TShape> ? TShape : never

/**
 * Every path a caller can ask for: `"debts"` is every field of each debt,
 * `"debts.lender"` one. `id` is none: it always comes back.
 */
export type FieldPath<TShape> = {
  [TKey in keyof TShape & string]: TKey extends "id"
    ? never
    : [NestedShape<TShape[TKey]>] extends [never]
      ? TKey
      : TKey | `${TKey}.${FieldPath<NestedShape<TShape[TKey]>>}`
}[keyof TShape & string]

/** The list or the record `field` is, from `list()` or `record()`. */
export const nestedOf = (
  field: FieldSchema | undefined
): ListSpec | RecordSpec | undefined =>
  field === undefined
    ? undefined
    : (nestedSpecs.get(field) as ListSpec | RecordSpec | undefined)
