/**
 * Marks the browser that asked for a sign-in or password reset link, so
 * `/verify` can tell the user's own click from a mail scanner opening the same
 * link elsewhere. It holds no secret: the token in the link is still what signs
 * the user in.
 */
export const SIGN_IN_REQUEST_COOKIE = "sign_in_requested"

// As long as a Supabase email link can live, so the mark never expires first.
const MAX_AGE_SECONDS = 24 * 60 * 60

export const rememberSignInRequest = () => {
  const secure = globalThis.location.protocol === "https:" ? "; Secure" : ""
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is too recent for older Safari and Firefox
  document.cookie = `${SIGN_IN_REQUEST_COOKIE}=1; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`
}
