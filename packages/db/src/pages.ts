// What a paged query takes and returns, shared by `findPage` (`./query`) and
// the `paged` option of `defineQuery` (`./next`).

/** Which rows a paged query returns: `limit` rows, after skipping `offset`. */
export interface PageInput {
  readonly limit: number
  readonly offset: number
}

/**
 * A paged query's result: its items, how many rows match in all, and whether
 * more follow this page.
 */
export interface Page<TItem> {
  /**
   * Whether more rows follow: `false` once the next page would start past
   * `maxOffset`.
   */
  readonly hasMore: boolean
  readonly items: TItem[]
  readonly total: number
}

/** The bounds of a paged query's `limit` and `offset`. */
export interface PageOptions {
  /** The `limit` when the caller sends none. 20 by default, or `maxLimit` when lower. */
  readonly defaultLimit?: number
  /** The largest `limit` the schema accepts. 50 by default. */
  readonly maxLimit?: number
  /** The largest `offset` the schema accepts. 10,000 by default. */
  readonly maxOffset?: number
}

export type PageLimits = Required<PageOptions>

const DEFAULT_PAGE_LIMITS: PageLimits = {
  defaultLimit: 20,
  maxLimit: 50,
  maxOffset: 10_000,
}

/** `paged: true` or `paged: { … }` as the limits it stands for. */
export const toPageLimits = (paged: true | PageOptions): PageLimits => {
  const options = paged === true ? {} : paged
  const maxLimit = options.maxLimit ?? DEFAULT_PAGE_LIMITS.maxLimit
  const limits = {
    defaultLimit:
      options.defaultLimit ??
      Math.min(DEFAULT_PAGE_LIMITS.defaultLimit, maxLimit),
    maxLimit,
    maxOffset: options.maxOffset ?? DEFAULT_PAGE_LIMITS.maxOffset,
  }
  const { defaultLimit, maxOffset } = limits
  if (
    !(
      isIntegerBetween(defaultLimit, 1, maxLimit) &&
      isIntegerBetween(maxLimit, 1, Number.MAX_SAFE_INTEGER) &&
      isIntegerBetween(maxOffset, 0, Number.MAX_SAFE_INTEGER)
    )
  ) {
    throw new RangeError(
      `paged needs whole numbers with 1 ≤ defaultLimit ≤ maxLimit and maxOffset ≥ 0, got ${JSON.stringify(limits)}`
    )
  }
  return limits
}

/**
 * `page` with `hasMore` turned `false` once the next page would start past
 * `maxOffset`, which the query refuses.
 */
export const stopAtMaxOffset = <TPage>(
  page: TPage,
  { limit, offset }: PageInput,
  { maxOffset }: PageLimits
): TPage =>
  offset + limit > maxOffset &&
  (page as Partial<Page<unknown>> | null | undefined)?.hasMore === true
    ? ({ ...page, hasMore: false } as TPage)
    : page

/** `items` mapped one by one, `total` and `hasMore` kept. */
export const mapPage = <TItem, TNext>(
  page: Page<TItem>,
  toItem: (item: TItem) => TNext
): Page<TNext> => ({ ...page, items: page.items.map(toItem) })

/** Whether `value` is a whole number from `min` to `max`. */
const isIntegerBetween = (value: unknown, min: number, max: number) =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max
