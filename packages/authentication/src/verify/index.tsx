/**
 * This page exists to guard against email prefetching by email providers.
 *
 * Certain email providers (e.g. Safe Links in Microsoft Defender for Office 365)
 * have spam detection or security features that prefetch URL links from incoming emails.
 * This would consume the confirmation URL instantly, leading to a "Token has expired or is invalid" error.
 *
 * By requiring users to click a button to confirm, we prevent automated prefetching
 * from invalidating the token before the user can use it.
 *
 * Some scanners also run the page and click the button. So a magic link or a
 * password reset link carrying `fallback=code` shows the button only in the
 * browser that asked for it (the marker cookie of `sign-in-request.ts`).
 * Anywhere else, the page asks for the code from the same email, which a
 * scanner cannot type.
 *
 * @see https://supabase.com/docs/guides/auth/auth-email-templates#email-prefetching
 */
import { cookies } from "next/headers"
import { SIGN_IN_REQUEST_COOKIE } from "../components/sign-in-request"
import type { VerifyErrorReporter } from "./form"
import { VerifyForm } from "./form"

/** A server component: render it from a server page, under `AuthProvider`. */
export async function Verify({
  buttonLabel = "Confirm email",
  codeSubtitle = "Enter your email and the code from the same email to continue.",
  codeTitle = "Enter your sign-in code",
  onError,
  title = "Verify your email",
}: {
  buttonLabel?: string
  codeSubtitle?: string
  codeTitle?: string
  /**
   * Called when the link lacks its `token_hash` or `type`. It crosses to the
   * browser, so pass a Server Function (`"use server"`).
   */
  onError?: VerifyErrorReporter
  title?: string
} = {}) {
  const cookieStore = await cookies()

  return (
    <VerifyForm
      buttonLabel={buttonLabel}
      codeSubtitle={codeSubtitle}
      codeTitle={codeTitle}
      isRequestedHere={cookieStore.has(SIGN_IN_REQUEST_COOKIE)}
      onError={onError}
      title={title}
    />
  )
}
