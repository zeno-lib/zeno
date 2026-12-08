// A paged query's schemas, built with Zod.
import * as z from "zod"
import type { ActionSchema, OutputSchema } from "./define-action.ts"
import type { PageInput, PageLimits } from "./pages.ts"

/**
 * An argument that takes `null` as left out, since a model often sends `null`
 * for an argument it skips.
 */
const nullAsMissing = (value: unknown) => value ?? undefined

// `limit` or `offset`.
const pagingArgument = (
  name: string,
  min: number,
  max: number,
  defaultValue: number
) => {
  const error = `${name} must be a whole number from ${min} to ${max}`
  return z.preprocess(
    nullAsMissing,
    z
      .int({ error })
      .min(min, { error })
      .max(max, { error })
      .default(defaultValue)
  )
}

/** `extended` with `schema`'s metadata, which `safeExtend` leaves behind. */
const withMetaOf = <TExtended extends z.ZodType>(
  extended: TExtended,
  schema: z.ZodType
): TExtended => {
  const meta = schema.meta()
  return meta ? extended.meta(meta) : extended
}

/**
 * A paged query's schema: its own Zod object plus `limit` and `offset`, checked
 * against `limits` and defaulted.
 */
export function withPageSchema<TInput, TParsedInput>(
  name: string,
  schema: ActionSchema<TInput, TParsedInput>,
  limits: PageLimits
): ActionSchema<TInput & Partial<PageInput>, TParsedInput & PageInput> {
  // `defineQuery`'s types make a paged query's schema a Zod object.
  const object = schema as unknown as z.ZodObject
  if ("limit" in object.shape || "offset" in object.shape) {
    throw new TypeError(
      `"${name}": paged adds limit and offset to its schema, which can't hold them already`
    )
  }
  const { defaultLimit, maxLimit, maxOffset } = limits
  return withMetaOf(
    object.safeExtend({
      limit: pagingArgument("limit", 1, maxLimit, defaultLimit).describe(
        `How many rows to return, ${defaultLimit} by default, at most ${maxLimit}`
      ),
      offset: pagingArgument("offset", 0, maxOffset, 0).describe(
        "How many rows to skip, to page past the first limit: the next page starts at this offset plus the limit"
      ),
    }),
    object
  ) as unknown as ActionSchema<
    TInput & Partial<PageInput>,
    TParsedInput & PageInput
  >
}

/** A paged query's `outputSchema`, with one item's schema in `items`. */
export const pagedOutputSchemaOf = (item: OutputSchema): OutputSchema =>
  z.object({
    hasMore: z.boolean().describe("Whether more rows follow this page"),
    items: z.array(item),
    total: z.int().min(0).describe("How many rows match in all"),
  })
