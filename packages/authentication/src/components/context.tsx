"use client"

import type { SupabaseClient } from "@supabase/supabase-js"
import { usePathname, useRouter } from "next/navigation"
import type { Dispatch, ReactNode, SetStateAction } from "react"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"
import { toast } from "sonner"
import { safeNextPath } from "../confirm/safe-next-path"
import { rememberSignInRequest } from "./sign-in-request"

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
  /** The provider's client, for the flows that call Auth themselves (OAuth). */
  supabase: SupabaseClient | null
}

const defaultHandleSubmit = () => Promise.resolve()
const defaultAuthState: AuthState = {
  code: "",
  email: "",
  handleSubmit: () => defaultHandleSubmit,
  loading: false,
  password: "",
  refusedEmail: null,
  setCode: () => "",
  setEmail: () => "",
  setPassword: () => "",
  supabase: null,
}

const AuthFormContext = createContext<AuthState>(defaultAuthState)
export const useAuthForm = () => useContext(AuthFormContext)

interface AuthFields {
  code: string
  email: string
  password: string
  // The app's own origin, where the email links back to.
  redirectTo: string
}

interface AuthError {
  code?: string
  message: string
}

interface AuthEffects {
  onMagicLinkRefused?: (email: string) => boolean | undefined
  router: ReturnType<typeof useRouter>
  setRefusedEmail: (email: string) => void
}

interface AuthAction {
  // Stays loading while the page navigates away, so the form cannot be sent
  // again (a used code, a second sign-in). The pathname change ends it.
  keepsLoading?: boolean
  // Handles an error the flow explains itself, instead of a toast. Returns
  // whether it did.
  onError?: (
    error: AuthError,
    fields: AuthFields,
    effects: AuthEffects
  ) => boolean
  onSuccess?: (effects: AuthEffects) => void
  request: (fields: AuthFields) => Promise<{ error: AuthError | null }>
}

// What each form view asks Supabase, and what follows. Sign-up submission is
// not wired here: see the commented-out case at the bottom of this file.
const getAuthActions = (
  supabase: SupabaseClient
): Partial<Record<AuthView, AuthAction>> => ({
  "recover-password": {
    onSuccess: () => {
      rememberSignInRequest()
      toast.message("Please check your email for a password reset link.")
    },
    request: ({ email, redirectTo }) =>
      supabase.auth.resetPasswordForEmail(email, { redirectTo }),
  },
  "reset-password": {
    onSuccess: ({ router }) => {
      toast.message("Password updated successfully")
      router.push("/")
    },
    request: ({ password }) => supabase.auth.updateUser({ password }),
  },
  "sign-in-magic-link": {
    // With `shouldCreateUser: false`, an email no account has fails with
    // `otp_disabled`. Telling the user so would tell anyone which emails have
    // an account, so the flow goes on as if the link were sent, unless the
    // app's `onMagicLinkRefused` asks to stay on the form.
    onError: (
      error,
      { email },
      { onMagicLinkRefused, router, setRefusedEmail }
    ) => {
      if (error.code !== "otp_disabled") {
        return false
      }
      if (onMagicLinkRefused?.(email) === true) {
        setRefusedEmail(email)
      } else {
        router.push("/email-sent")
      }
      return true
    },
    onSuccess: ({ router }) => {
      rememberSignInRequest()
      router.push("/email-sent")
    },
    request: ({ email, redirectTo }) => {
      // The email's `{{ .RedirectTo }}`, which the template passes on as `next`.
      const next = getNextPath()
      return supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: next
            ? new URL(next, redirectTo).toString()
            : redirectTo,
          shouldCreateUser: false,
        },
      })
    },
  },
  "sign-in-password": {
    keepsLoading: true,
    onSuccess: ({ router }) => router.push(getNextPath() ?? "/"),
    request: ({ email, password }) =>
      supabase.auth.signInWithPassword({ email, password }),
  },
  // The code from a magic link email, typed on `/verify` in a browser that did
  // not ask for the link. No `token_hash` is involved, so nothing secret lands
  // in the browser history.
  verify: {
    keepsLoading: true,
    onSuccess: ({ router }) => router.push(getNextPath() ?? "/"),
    request: ({ code, email }) =>
      supabase.auth.verifyOtp({ email, token: code, type: "email" }),
  },
  // The code from a password reset email: it signs the user in for the reset.
  "verify-recovery": {
    keepsLoading: true,
    onSuccess: ({ router }) => router.push("/reset-password"),
    request: ({ code, email }) =>
      supabase.auth.verifyOtp({ email, token: code, type: "recovery" }),
  },
})

/** Runs `action`, and returns whether the form keeps loading for a redirect. */
async function runAction(
  action: AuthAction,
  fields: AuthFields,
  effects: AuthEffects
): Promise<boolean> {
  const { error } = await action.request(fields)
  if (!error) {
    action.onSuccess?.(effects)
    return action.keepsLoading ?? false
  }
  if (!action.onError?.(error, fields, effects)) {
    toast.error(error.message)
  }
  return false
}

interface AuthProviderProps {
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
  resetPasswordRedirectPath?: string
  supabase: SupabaseClient
  verifyRedirectPath?: string
}

export const AuthProvider = ({
  appBaseUrl,
  children,
  onMagicLinkRefused,
  verifyRedirectPath: _verifyRedirectPath = "/verify",
  supabase,
}: AuthProviderProps) => {
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [refusedEmail, setRefusedEmail] = useState<string | null>(null)
  const router = useRouter()
  const pathname = usePathname()
  const redirectTo = appBaseUrl || getBaseUrl()

  // The provider outlives a navigation between the auth screens, so a form
  // that kept loading for its redirect is released once the page changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each pathname change on purpose
  useEffect(() => {
    setLoading(false)
  }, [pathname])

  const handleSubmit = useCallback(
    (view: AuthView) => async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const action = getAuthActions(supabase)[view]
      if (!action) {
        return
      }
      setLoading(true)
      let keepsLoading = false
      try {
        keepsLoading = await runAction(
          action,
          { code, email, password, redirectTo },
          { onMagicLinkRefused, router, setRefusedEmail }
        )
      } catch (error) {
        if (error instanceof Error) {
          toast.error(error.message)
        }
        throw error
      } finally {
        if (!keepsLoading) {
          setLoading(false)
        }
      }
    },
    [code, email, onMagicLinkRefused, password, redirectTo, router, supabase]
  )

  return (
    <AuthFormContext.Provider
      value={{
        code,
        email,
        handleSubmit,
        loading,
        password,
        refusedEmail,
        setCode,
        setEmail,
        setPassword,
        supabase,
      }}
    >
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
