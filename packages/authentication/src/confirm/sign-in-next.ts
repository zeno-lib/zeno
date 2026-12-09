/**
 * The cookie that carries where to go once an email link signs the user in.
 * The sign-in flow sets it beside the marker of `sign-in-request.ts`, in the
 * browser that asked for the link, and `confirm` follows it. It never rides in
 * the link: the template builds the link from `{{ .RedirectTo }}`, which must
 * stay the app's bare base URL. It is a hint, not a secret: `confirm` still
 * runs it through `safeNextPath`.
 */
export const SIGN_IN_NEXT_COOKIE = "sign_in_next"
