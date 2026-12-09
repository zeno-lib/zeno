"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import type { ReactNode } from "react"
import { Suspense, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import { Container } from "../components/container"
import { useAuthForm } from "../components/context"
import { EmailInput, PasswordInput } from "../components/inputs"
import { AboutMagicLinks } from "./about-magic-links"
import type { OAuthMethod, SignInMethods } from "./methods"
import { isEmailMethod } from "./methods"
import { OAuthButton } from "./oauth-button"

const DEFAULT_METHODS: SignInMethods = [
  { method: "magic-link" },
  { method: "password" },
]

/* Pre-fills the email from `?email=`. On its own under `Suspense`, so the rest
   of the form still prerenders on a static page. */
const EmailFromSearchParams = () => {
  const emailParam = useSearchParams().get("email")
  const { setEmail } = useAuthForm()

  useEffect(() => {
    if (emailParam) {
      setEmail(emailParam)
    }
  }, [emailParam, setEmail])

  return null
}

type Mode = "magic-link" | "password"

const OAuthButtons = ({
  callbackPath,
  methods,
  withDivider,
}: {
  callbackPath: string
  methods: OAuthMethod[]
  withDivider: boolean
}) => (
  <>
    {methods.map((entry) => (
      <OAuthButton
        callbackPath={callbackPath}
        entry={entry}
        // The same provider may come twice, such as two Workspace domains.
        key={`${entry.method}:${entry.label ?? ""}:${JSON.stringify(entry.queryParams ?? {})}`}
      />
    ))}
    {withDivider && (
      <div className="flex items-center gap-3 text-muted-foreground text-sm">
        <div className="h-px flex-1 bg-border" />
        or
        <div className="h-px flex-1 bg-border" />
      </div>
    )}
  </>
)

const MagicLinkNote = ({
  hasPassword,
  mode,
  onModeChange,
}: {
  hasPassword: boolean
  mode: Mode
  onModeChange: (mode: Mode) => void
}) => (
  <div className="flex items-center gap-2 text-muted-foreground">
    <div className="text-sm leading-tight">
      {mode === "magic-link" && <>You will receive a login link by email. </>}
      <>For your security, we recommend not using a password. </>
      <Dialog disablePointerDismissal>
        <DialogTrigger className="link">Learn more</DialogTrigger>
        <DialogContent>
          <AboutMagicLinks />
        </DialogContent>
      </Dialog>
      .{" "}
      {hasPassword && mode === "magic-link" && (
        <button
          className="link"
          onClick={() => onModeChange("password")}
          type="button"
        >
          Still want to use a password?
        </button>
      )}
      {mode === "password" && (
        <button
          className="link"
          onClick={() => onModeChange("magic-link")}
          type="button"
        >
          Use magic link instead
        </button>
      )}
    </div>
  </div>
)

export function SignIn({
  callbackPath = "/auth/callback",
  methods = DEFAULT_METHODS,
  refusedNotice,
  title = "Happy to see you again!",
}: {
  /** Where an OAuth provider returns the user: the route that mounts `@zeno-lib/authentication/callback`. */
  callbackPath?: string
  /** The ways to sign in, in order. Defaults to a magic link, then a password. */
  methods?: SignInMethods
  /**
   * Shown under the email when `AuthProvider`'s `onMagicLinkRefused` kept the
   * user on the form, until they edit the email. A short default otherwise.
   */
  refusedNotice?: (email: string) => ReactNode
  title?: string
}) {
  if (methods.length === 0) {
    throw new Error("SignIn needs at least one method")
  }
  const emailMethods = methods.filter(isEmailMethod)
  const oauthMethods = methods.filter(
    (entry): entry is OAuthMethod => !isEmailMethod(entry)
  )
  const magicLink = emailMethods.find((entry) => entry.method === "magic-link")
  const password = emailMethods.find((entry) => entry.method === "password")
  const [mode, setMode] = useState<Mode>(emailMethods[0]?.method ?? "password")
  const { email, handleSubmit, loading, refusedEmail } = useAuthForm()
  const submitLabel =
    (mode === "magic-link" ? magicLink : password)?.submitLabel ?? "Sign in"
  const showRefused = mode === "magic-link" && refusedEmail === email

  return (
    <Container
      // subtitle={
      //   <>
      //     Don&apos;t have an account yet?&nbsp;
      //     <Link className="link" href="/sign-up">
      //       Create an account
      //     </Link>
      //   </>
      // }
      title={title}
    >
      <Suspense>
        <EmailFromSearchParams />
      </Suspense>
      {oauthMethods.length > 0 && (
        <OAuthButtons
          callbackPath={callbackPath}
          methods={oauthMethods}
          withDivider={emailMethods.length > 0}
        />
      )}
      {emailMethods.length > 0 && (
        <form
          className="flex flex-col gap-6"
          onSubmit={handleSubmit(
            mode === "magic-link" ? "sign-in-magic-link" : "sign-in-password"
          )}
        >
          <EmailInput />
          {showRefused &&
            (refusedNotice?.(email) ?? (
              <p className="text-destructive text-sm" role="alert">
                No account uses this email. Check its spelling.
              </p>
            ))}
          {mode === "password" && <PasswordInput />}
          <div className="flex flex-col gap-2">
            <Button disabled={loading} type="submit">
              {submitLabel}
            </Button>

            {mode === "password" && (
              <Button
                render={<Link href="/recover-password">Recover password</Link>}
                variant="link"
              />
            )}
          </div>
        </form>
      )}
      {magicLink && (
        <MagicLinkNote
          hasPassword={Boolean(password)}
          mode={mode}
          onModeChange={setMode}
        />
      )}
    </Container>
  )
}
