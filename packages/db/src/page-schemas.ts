// A paged query's schemas, built with Zod.
import * as z from "zod"
import type { DefinitionSchema, OutputSchema } from "./definitions.ts"
import type { PageInput, PageLimits } from "./pages.ts"

/** Takes `null` as missing: a model often sends it for an argument it skips. */
const nullAsMissing = (value: unknown) => value ?? undefined

// `limit`: a whole number from 1 to `maxLimit`, `defaultLimit` when missing.
const limitArgument = ({ defaultLimit, maxLimit }: PageLimits) => {
  const error = `limit must be a whole number from 1 to ${maxLimit}`
  return z.preprocess(
    nullAsMissing,
    z
      .int({ error })
      .min(1, { error })
      .max(maxLimit, { error })
      .default(defaultLimit)
  )
}

// `offset`: a whole number, 0 or more, and 0 when missing.
const offsetArgument = () => {
  const error = "offset must be a whole number, 0 or more"
  return z.preprocess(
    nullAsMissing,
    z.int({ error }).min(0, { error }).default(0)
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
 * and defaulted.
 */
export function withPageSchema<TInput, TParsedInput>(
  name: string,
  schema: DefinitionSchema<TInput, TParsedInput>,
  limits: PageLimits
): DefinitionSchema<TInput & Partial<PageInput>, TParsedInput & PageInput> {
  // `defineQuery`'s types make a paged query's schema a Zod object.
  const object = schema as unknown as z.ZodObject
  if ("limit" in object.shape || "offset" in object.shape) {
    throw new TypeError(
      `"${name}": paged adds limit and offset to its schema, which can't hold them already`
    )
  }
  const { defaultLimit, maxLimit } = limits
  return withMetaOf(
    object.safeExtend({
      limit: limitArgument(limits).describe(
        `How many rows to return, ${defaultLimit} by default, at most ${maxLimit}`
      ),
      offset: offsetArgument().describe(
        "How many rows to skip, to page past the first limit: the next page starts at this offset plus the limit"
      ),
    }),
    object
  ) as unknown as DefinitionSchema<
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
