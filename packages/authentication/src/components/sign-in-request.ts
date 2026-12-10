import { encodeSignInNext, SIGN_IN_NEXT_COOKIE } from "../confirm/sign-in-next"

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

/** Marks this browser as the one that asked for the link. */
export const markSignInRequest = () =>
  setCookie(SIGN_IN_REQUEST_COOKIE, "1", MAX_AGE_SECONDS)

/**
 * Keeps `next` (a path on the app) for `confirm` to follow once the magic link
 * just sent to `email` signs the user in. `null` clears the last request's, so
 * the new link never goes somewhere stale.
 */
export const rememberSignInNext = (email: string, next: string | null) => {
  if (next) {
    setCookie(
      SIGN_IN_NEXT_COOKIE,
      encodeURIComponent(encodeSignInNext(email, next)),
      MAX_AGE_SECONDS
    )
  } else {
    setCookie(SIGN_IN_NEXT_COOKIE, "", 0)
  }
}
