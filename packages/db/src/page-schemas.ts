// A paged query's schemas, built with Zod.
import * as z from "zod"
import type { DefinitionSchema, OutputSchema } from "./definitions.ts"
import type { PageInput, PageLimits } from "./pages.ts"
import { extendOwnSchema, nullAsMissing } from "./query-schema.ts"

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

/**
 * A paged query's schema: its own Zod object plus `limit` and `offset`, checked
 * and defaulted.
 */
export function withPageSchema<TInput, TParsedInput>(
  name: string,
  schema: DefinitionSchema<TInput, TParsedInput>,
  limits: PageLimits
): DefinitionSchema<TInput & Partial<PageInput>, TParsedInput & PageInput> {
  const { defaultLimit, maxLimit } = limits
  return extendOwnSchema(
    name,
    schema,
    {
      limit: limitArgument(limits).describe(
        `How many rows to return, ${defaultLimit} by default, at most ${maxLimit}`
      ),
      offset: offsetArgument().describe(
        "How many rows to skip, to page past the first limit: the next page starts at this offset plus the limit"
      ),
    },
    "paged"
  ) as unknown as DefinitionSchema<
    TInput & Partial<PageInput>,
    TParsedInput & PageInput
  >
}

/**
 * The schema of a page of `item`s, `{ items, total, hasMore }`, as a page of a
 * paged query and a `list()` answer it. `about` says what `total` and `hasMore`
 * count.
 */
export const pageSchemaOf = <TItem extends z.ZodType>(
  item: TItem,
  about: { readonly hasMore: string; readonly total: string }
) =>
  z.object({
    hasMore: z.boolean().describe(about.hasMore),
    items: z.array(item),
    total: z.int().min(0).describe(about.total),
  })

/** A paged query's `outputSchema`, with one item's schema in `items`. */
export const pagedOutputSchemaOf = (item: OutputSchema): OutputSchema =>
  pageSchemaOf(item, {
    hasMore: "Whether more rows follow this page",
    total: "How many rows match in all",
  })
