import { SIGN_IN_NEXT_COOKIE } from "../confirm/sign-in-next"

/**
 * Marks the browser that asked for a sign-in or password reset link, so
 * `/verify` can tell the user's own click from a mail scanner opening the same
 * link elsewhere. It holds no secret: the token in the link is still what signs
 * the user in.
 */
export const SIGN_IN_REQUEST_COOKIE = "sign_in_requested"

// As long as a Supabase email link can live, so the mark never expires first.
const MAX_AGE_SECONDS = 24 * 60 * 60

const setCookie = (name: string, value: string, maxAge: number) => {
  const secure = globalThis.location.protocol === "https:" ? "; Secure" : ""
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is too recent for older Safari and Firefox
  document.cookie = `${name}=${value}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`
}

/**
 * Marks this browser, and keeps `next` (a path on the app) for `confirm` to
 * follow once a magic link signs the user in. `null` clears the last request's
 * `next`, so it never sends a later link somewhere stale; leave it out to keep
 * it, when no new email went out.
 */
export const rememberSignInRequest = (next?: string | null) => {
  setCookie(SIGN_IN_REQUEST_COOKIE, "1", MAX_AGE_SECONDS)
  if (next !== undefined) {
    setCookie(
      SIGN_IN_NEXT_COOKIE,
      next ? encodeURIComponent(next) : "",
      next ? MAX_AGE_SECONDS : 0
    )
  }
}
