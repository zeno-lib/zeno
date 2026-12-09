// What `defineQuery` keeps of a query with `defaultFields`, once, when it is
// defined.
import * as z from "zod"
import type { AnyShape, FieldSchema } from "./shape.ts"
import { nestedOf } from "./shape.ts"

/** What `defineQuery` keeps of a query with `defaultFields`. */
export interface FieldsSpec {
  readonly defaultFields: readonly string[]
  /** The Zod object that declares the query's fields. */
  readonly object: z.ZodObject
  /** The query's `outputSchema`: `object`, or `object` made `.nullable()`. */
  readonly outputSchema: FieldSchema
  /** Every path a caller may name. `toFieldsSpec` refuses a query with none. */
  readonly paths: readonly [string, ...string[]]
  /** The query's name, which errors quote. */
  readonly queryName: string
}

const hasItems = <T>(items: readonly T[]): items is readonly [T, ...T[]] =>
  items.length > 0

const pathsOf = (shape: AnyShape, at = ""): string[] =>
  Object.entries(shape).flatMap(([name, field]) => {
    if (name === "id") {
      return []
    }
    const nested = nestedOf(field)
    const path = at + name
    return nested ? [path, ...pathsOf(nested.shape, `${path}.`)] : [path]
  })

// The Zod object a query declares its fields in. `defineQuery`'s types make its
// `outputSchema` that object, or that object made `.nullable()`.
const objectOf = (outputSchema: FieldSchema) => {
  if (outputSchema instanceof z.ZodNullable) {
    return outputSchema.unwrap() as z.ZodObject
  }
  return outputSchema as z.ZodObject
}

/**
 * The fields of a query with `defaultFields`, from its `outputSchema`. A query
 * with no field besides `id` throws, since a caller would have none to pick.
 */
export function toFieldsSpec(
  queryName: string,
  outputSchema: FieldSchema,
  defaultFields: readonly string[]
): FieldsSpec {
  const object = objectOf(outputSchema)
  const paths = pathsOf(object.shape)
  if (!hasItems(paths)) {
    throw new TypeError(
      `"${queryName}" has no fields besides id: a caller would have nothing to pick`
    )
  }
  return { defaultFields, object, outputSchema, paths, queryName }
}
