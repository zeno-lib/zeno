import type { Provider } from "@supabase/supabase-js"
import type { ReactNode } from "react"

/** An email method: the email form, with or without a password. */
interface EmailMethod {
  method: "magic-link" | "password"
  /** The submit button's label while this method is the form's. */
  submitLabel?: string
}

/**
 * A provider of Supabase Auth's social login, such as `google`. It sends the
 * user to the provider, then back through the app's `/auth/callback` route.
 */
export interface OAuthMethod {
  /** Shown before the label; Google gets its mark by default. */
  icon?: ReactNode
  /** Defaults to "Continue with <Provider>". */
  label?: string
  method: Provider
  /**
   * Passed on to the provider, such as Google's `hd` (pre-selects a Workspace
   * domain; it restricts nothing, so enforce the domain in an Auth hook) and
   * `prompt: "select_account"`.
   */
  queryParams?: Record<string, string>
  /** Space-separated extra scopes to ask the provider for. */
  scopes?: string
}

export type SignInMethod = EmailMethod | OAuthMethod

/** At least one method; the OAuth buttons come first, then the email form. */
export type SignInMethods = readonly [SignInMethod, ...SignInMethod[]]

export const isEmailMethod = (entry: SignInMethod): entry is EmailMethod =>
  entry.method === "magic-link" || entry.method === "password"
