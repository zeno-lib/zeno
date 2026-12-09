// A query's own schema with the keys an option such as `paged` or
// `defaultFields` adds to it, as the paged and the fields schemas build it.
import type * as z from "zod"

/**
 * An argument that takes `null` as left out, since a model often sends `null`
 * for an argument it skips.
 */
export const nullAsMissing = (value: unknown) => value ?? undefined

/** `extended` with `schema`'s metadata, which `safeExtend` leaves behind. */
export const withMetaOf = <TExtended extends z.ZodType>(
  extended: TExtended,
  schema: z.ZodType
): TExtended => {
  const meta = schema.meta()
  return meta ? extended.meta(meta) : extended
}

/**
 * The query's own Zod object plus `added`, keeping its checks and metadata. A
 * schema holding one of those keys throws, naming the query and the `option`.
 */
export function extendOwnSchema(
  name: string,
  schema: unknown,
  added: Readonly<Record<string, z.ZodType>>,
  option: string
): z.ZodObject {
  // `defineQuery`'s types make the query's schema a Zod object.
  const object = schema as z.ZodObject
  const keys = Object.keys(added)
  if (keys.some((key) => key in object.shape)) {
    throw new TypeError(
      `"${name}": ${option} adds ${keys.join(" and ")} to its schema, which can't hold ${keys.length === 1 ? "it" : "them"} already`
    )
  }
  return withMetaOf(object.safeExtend(added), object)
}
