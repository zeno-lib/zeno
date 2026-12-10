"use client"

import type { SupabaseClient } from "@supabase/supabase-js"
import type { Route } from "next"
import { useRouter } from "next/navigation"
import type { Dispatch, ReactNode, SetStateAction } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
} from "react"
import { toast } from "sonner"
import { safeNextPath } from "../confirm/safe-next-path"
import { markSignInRequest, rememberSignInNext } from "./sign-in-request"

// Helper function to safely get origin
const getBaseUrl = () => {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.location?.origin !== undefined
  ) {
    return globalThis.location.origin
  }
  // Provide a default or handle server-side case appropriately
  // Using NEXT_PUBLIC_SITE_URL environment variable is a common pattern
  return process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
}

/**
 * Where to go after signing in: the `next` query parameter of the current page,
 * when it is a path on this app (the OAuth consent page sends a signed-out user
 * to `/sign-in?next=…`).
 */
export const getNextPath = () =>
  typeof globalThis.location === "undefined"
    ? null
    : safeNextPath(
        new URLSearchParams(globalThis.location.search).get("next"),
        globalThis.location.origin
      )

export type AuthView =
  | "recover-password"
  | "reset-password"
  | "sign-in-password"
  | "sign-in-magic-link"
  | "sign-out"
  | "sign-up"
  | "verify"
  | "verify-recovery"

interface AuthState {
  /** Where Auth sends the user back to: `appBaseUrl`, or this page's origin. */
  baseUrl: string
  code: string
  email: string
  handleSubmit: (
    view: AuthView
  ) => (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  loading: boolean
  password: string
  /**
   * The last email a magic link was refused for, because no account has it.
   * Set only when `onMagicLinkRefused` asked to stay on the form.
   */
  refusedEmail: string | null
  setCode: Dispatch<SetStateAction<string>>
  setEmail: Dispatch<SetStateAction<string>>
  setPassword: Dispatch<SetStateAction<string>>
  /** The provider's client, for the flows that call Auth themselves. */
  supabase: SupabaseClient
}

const AuthFormContext = createContext<AuthState | null>(null)

/** The auth form state. Every flow renders under `AuthProvider`. */
export const useAuthForm = () => {
  const state = useContext(AuthFormContext)
  if (!state) {
    throw new Error("The auth flows render under AuthProvider")
  }
  return state
}

interface AuthFields {
  code: string
  email: string
  password: string
  // The app's base URL, with no trailing slash: the email's `{{ .RedirectTo }}`,
  // which the template follows with `/verify?…`.
  redirectTo: string
}

interface AuthError {
  code?: string
  message: string
}

interface AuthEffects {
  /** Pushes `href` in a transition: the form stays loading until it settles. */
  navigate: (href: Route) => void
  onMagicLinkRefused?: (email: string) => boolean | undefined
  setRefusedEmail: (email: string) => void
}

interface AuthAction {
  // Handles an error the flow explains itself, instead of a toast. Returns
  // whether it did.
  onError?: (
    error: AuthError,
    fields: AuthFields,
    effects: AuthEffects
  ) => boolean
  onSuccess?: (effects: AuthEffects, fields: AuthFields) => void
  request: (fields: AuthFields) => Promise<{ error: AuthError | null }>
}

const TRAILING_SLASHES = /\/+$/u

// A reset email sent, or one the per-address limit says went out moments ago.
const announceResetSent = () => {
  markSignInRequest()
  toast.message("Please check your email for a password reset link.")
}

// Too many emails to one address, which only an address with an account reaches.
const OVER_EMAIL_LIMIT = "over_email_send_rate_limit"

// What each form view asks Supabase, and what follows. Sign-up submission is
// not wired here: see the commented-out case at the bottom of this file.
const getAuthActions = (
  supabase: SupabaseClient
): Partial<Record<AuthView, AuthAction>> => ({
  "recover-password": {
    // Auth limits the emails sent to one address, and an address without an
    // account never reaches that limit: answer it like a success.
    onError: (error) => {
      if (error.code !== OVER_EMAIL_LIMIT) {
        return false
      }
      announceResetSent()
      return true
    },
    onSuccess: announceResetSent,
    request: ({ email, redirectTo }) =>
      supabase.auth.resetPasswordForEmail(email, { redirectTo }),
  },
  "reset-password": {
    onSuccess: ({ navigate }) => {
      toast.message("Password updated successfully")
      navigate("/")
    },
    request: ({ password }) => supabase.auth.updateUser({ password }),
  },
  "sign-in-magic-link": {
    // With `shouldCreateUser: false`, an email no account has fails with
    // `otp_disabled`. Telling the user so would tell anyone which emails have
    // an account, so the flow goes on as if the link were sent, unless the
    // app's `onMagicLinkRefused` asks to stay on the form. The per-address
    // email limit only an account can reach gets the same answer: a link was
    // sent moments ago, and it keeps the `next` it was sent with.
    onError: (
      error,
      { email },
      { navigate, onMagicLinkRefused, setRefusedEmail }
    ) => {
      if (error.code === OVER_EMAIL_LIMIT) {
        markSignInRequest()
        navigate("/email-sent")
        return true
      }
      if (error.code !== "otp_disabled") {
        return false
      }
      if (onMagicLinkRefused?.(email) === true) {
        setRefusedEmail(email)
      } else {
        navigate("/email-sent")
      }
      return true
    },
    onSuccess: ({ navigate }, { email }) => {
      // `next` stays in this browser: the link itself is built on the bare
      // `redirectTo`, and `confirm` follows the cookie.
      markSignInRequest()
      rememberSignInNext(email, getNextPath())
      navigate("/email-sent")
    },
    request: ({ email, redirectTo }) =>
      supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo, shouldCreateUser: false },
      }),
  },
  "sign-in-password": {
    onSuccess: ({ navigate }) => navigate(getNextPath() ?? "/"),
    request: ({ email, password }) =>
      supabase.auth.signInWithPassword({ email, password }),
  },
  // The code from a magic link email, typed on `/verify` in a browser that did
  // not ask for the link. No `token_hash` is involved, so nothing secret lands
  // in the browser history. The `next` the request kept stays in the browser
  // that asked, so this one goes to `/`.
  verify: {
    onSuccess: ({ navigate }) => navigate("/"),
    request: ({ code, email }) =>
      supabase.auth.verifyOtp({ email, token: code, type: "email" }),
  },
  // The code from a password reset email: it signs the user in for the reset.
  "verify-recovery": {
    onSuccess: ({ navigate }) => navigate("/reset-password"),
    request: ({ code, email }) =>
      supabase.auth.verifyOtp({ email, token: code, type: "recovery" }),
  },
})

async function runAction(
  action: AuthAction,
  fields: AuthFields,
  effects: AuthEffects
): Promise<void> {
  const { error } = await action.request(fields)
  if (!error) {
    action.onSuccess?.(effects, fields)
  } else if (!action.onError?.(error, fields, effects)) {
    toast.error(error.message)
  }
}

interface AuthProviderProps {
  /**
   * The app's base URL, such as `https://app.example.com`: where Auth sends
   * the user back, and the email's `{{ .RedirectTo }}`. Defaults to this
   * page's origin. List it in Auth's Redirect URLs. Keep it on this page's
   * host: the cookies that mark this browser live there, and a link that lands
   * elsewhere finds neither.
   */
  appBaseUrl?: string
  children: ReactNode
  /**
   * Called when Supabase refuses a magic link because no account has the
   * email. By default the flow then goes to `/email-sent`, as if the link were
   * sent, so the form never reveals whether an account exists. Return `true` to
   * stay on the form instead, and render your own message through `SignIn`'s
   * `refusedNotice`: that does reveal it, so decide it for your audience.
   */
  onMagicLinkRefused?: (email: string) => boolean | undefined
  supabase: SupabaseClient
}

export const AuthProvider = ({
  appBaseUrl,
  children,
  onMagicLinkRefused,
  supabase,
}: AuthProviderProps) => {
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [refusedEmail, setRefusedEmail] = useState<string | null>(null)
  const router = useRouter()
  // A redirect after a success keeps the form loading until it settles, so the
  // form cannot be sent again meanwhile (a used code, a second sign-in), and
  // is free again even when the navigation lands back on the same page.
  const [isNavigating, startTransition] = useTransition()
  const navigate = useCallback(
    (href: Route) => startTransition(() => router.push(href)),
    [router]
  )
  const actions = useMemo(() => getAuthActions(supabase), [supabase])
  const baseUrl = appBaseUrl || getBaseUrl()
  // The email links' base: without a trailing slash, since the templates
  // append `/verify`. OAuth resolves its callback against `baseUrl` as given.
  const redirectTo = baseUrl.replace(TRAILING_SLASHES, "")

  const handleSubmit = useCallback(
    (view: AuthView) => async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const action = actions[view]
      if (!action) {
        return
      }
      setLoading(true)
      try {
        await runAction(
          action,
          { code, email, password, redirectTo },
          { navigate, onMagicLinkRefused, setRefusedEmail }
        )
      } catch (error) {
        if (error instanceof Error) {
          toast.error(error.message)
        }
        throw error
      } finally {
        setLoading(false)
      }
    },
    [actions, code, email, navigate, onMagicLinkRefused, password, redirectTo]
  )

  const isLoading = loading || isNavigating
  const value = useMemo(
    () => ({
      baseUrl,
      code,
      email,
      handleSubmit,
      loading: isLoading,
      password,
      refusedEmail,
      setCode,
      setEmail,
      setPassword,
      supabase,
    }),
    [
      baseUrl,
      code,
      email,
      handleSubmit,
      isLoading,
      password,
      refusedEmail,
      supabase,
    ]
  )

  return (
    <AuthFormContext.Provider value={value}>
      {children}
    </AuthFormContext.Provider>
  )
}

// case "sign-up": {
//   const {
//     data: { session, user },
//     error,
//   } = await supabase.auth.signUp({
//     email,
//     options: { emailRedirectTo: redirectTo },
//     password,
//   })
//
//   if (error) {
//     throw error
//   } else if (user && !session) {
//     toast.message("Please check your email for a verification link.")
//   }
//   break
// }
