/**
 * The cookie that carries where to go once a magic link signs the user in.
 * The sign-in flow sets it beside the marker of `sign-in-request.ts`, in the
 * browser that asked for the link, and `confirm` follows it. It never rides in
 * the link: the template builds the link from `{{ .RedirectTo }}`, which must
 * stay the app's bare base URL. It is a hint, not a secret: `confirm` still
 * runs it through `safeNextPath`.
 */
export const SIGN_IN_NEXT_COOKIE = "sign_in_next"

const normalizeEmail = (email: string) => email.trim().toLowerCase()

/**
 * The cookie's value: `next`, bound to the email the link went to, so a link
 * for another account opened in the same browser never follows it.
 */
export const encodeSignInNext = (email: string, next: string) =>
  JSON.stringify([normalizeEmail(email), next])

/** The `next` of `value`, when it was kept for `email`. */
export const decodeSignInNext = (
  value: string | undefined,
  email: string | undefined
): string | null => {
  if (!(value && email)) {
    return null
  }
  try {
    const [owner, next] = JSON.parse(value) as unknown[]
    return owner === normalizeEmail(email) && typeof next === "string"
      ? next
      : null
  } catch {
    return null
  }
}
