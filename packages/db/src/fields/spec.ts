// What `defineQuery` keeps of a query with `defaultFields`, once, when it is
// defined.
import * as z from "zod"
import type { AnyShape, FieldSchema } from "./shape.ts"
import { nestedOf } from "./shape.ts"

/** What `defineQuery` keeps of a query with `defaultFields`. */
export interface FieldsSpec {
  readonly defaultFields: readonly string[]
  /** Whether its `outputSchema` is `.nullable()`, so it may answer `null`. */
  readonly nullable: boolean
  /** The query's `outputSchema`: a Zod object, or one made `.nullable()`. */
  readonly outputSchema: FieldSchema
  /** Every path a caller may name. `toFieldsSpec` refuses a query with none. */
  readonly paths: readonly [string, ...string[]]
  /** The query's name, which errors quote. */
  readonly queryName: string
  /** The fields of the query's Zod object. */
  readonly shape: AnyShape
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

// The Zod object a query declares its fields in: its `outputSchema`, or the
// object inside it when it is `.nullable()`.
const objectOf = (outputSchema: FieldSchema) =>
  (outputSchema instanceof z.ZodNullable
    ? outputSchema.unwrap()
    : outputSchema) as z.ZodObject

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
  const shape: AnyShape = object.shape
  const paths = pathsOf(shape)
  if (!hasItems(paths)) {
    throw new TypeError(
      `"${queryName}" has no fields besides id: a caller would have nothing to pick`
    )
  }
  return {
    defaultFields,
    nullable: object !== outputSchema,
    outputSchema,
    paths,
    queryName,
    shape,
  }
}
