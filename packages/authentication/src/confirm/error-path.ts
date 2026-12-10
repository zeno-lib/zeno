/**
 * The error page with `message` as its `error` parameter, encoded: a raw
 * message with `&` or `#` would cut the parameter short or add another.
 */
export const errorPath = (message: string) =>
  `/error?${new URLSearchParams({ error: message })}` as const
