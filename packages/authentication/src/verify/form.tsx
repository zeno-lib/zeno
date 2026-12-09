"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Container } from "../components/container"
import type { AuthView } from "../components/context"
import { useAuthForm } from "../components/context"
import { CodeInput, EmailInput } from "../components/inputs"

export type VerifyErrorReporter = (
  message: string,
  context: Record<string, string | null>
) => Promise<void> | void

// The link types whose email carries a code, and the view that checks it.
const CODE_VIEWS: Partial<Record<string, AuthView>> = {
  magiclink: "verify",
  recovery: "verify-recovery",
}

interface VerifyFormProps {
  buttonLabel: string
  codeSubtitle: string
  codeTitle: string
  isRequestedHere: boolean
  onError?: VerifyErrorReporter
  title: string
}

export function VerifyForm({
  buttonLabel,
  codeSubtitle,
  codeTitle,
  isRequestedHere,
  onError,
  title,
}: VerifyFormProps) {
  const searchParams = useSearchParams()
  const type = searchParams.get("type") ?? ""
  // `type` comes from the URL: only the table's own keys, never `constructor`.
  const codeView = Object.hasOwn(CODE_VIEWS, type)
    ? CODE_VIEWS[type]
    : undefined
  const isCodeFallback = searchParams.get("fallback") === "code"

  if (codeView && isCodeFallback && !isRequestedHere) {
    return (
      <CodeForm
        buttonLabel={buttonLabel}
        subtitle={codeSubtitle}
        title={codeTitle}
        view={codeView}
      />
    )
  }

  return (
    <ConfirmButton buttonLabel={buttonLabel} onError={onError} title={title} />
  )
}

function CodeForm({
  buttonLabel,
  subtitle,
  title,
  view,
}: {
  buttonLabel: string
  subtitle: string
  title: string
  view: AuthView
}) {
  const { handleSubmit, loading } = useAuthForm()

  return (
    <Container subtitle={subtitle} title={title}>
      <form className="flex flex-col gap-6" onSubmit={handleSubmit(view)}>
        <EmailInput />
        <CodeInput />
        <Button disabled={loading} type="submit">
          {buttonLabel}
        </Button>
      </form>
    </Container>
  )
}

function ConfirmButton({
  buttonLabel,
  onError,
  title,
}: {
  buttonLabel: string
  onError?: VerifyErrorReporter
  title: string
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  // A second click before the navigation would send a used token to `/confirm`.
  const redirecting = useRef<boolean>(false)

  const token_hash = searchParams.get("token_hash")
  const type = searchParams.get("type")
  const next = searchParams.get("next")

  const handleRedirect = useCallback(() => {
    if (redirecting.current) {
      return
    }
    redirecting.current = true
    setLoading(true)
    if (token_hash && type) {
      const params = new URLSearchParams({ token_hash, type })
      if (next) {
        params.set("next", next)
      }
      router.replace(`/confirm?${params}`)
    } else {
      toast.error("Something went wrong", {
        description: "Please try logging in again.",
      })
      Promise.resolve(
        onError?.(
          "Verify email redirect failed: missing token_hash or type query parameters",
          { next, token_hash, type }
        )
      ).catch(() => undefined)
      router.push("/sign-in")
    }
  }, [token_hash, type, next, onError, router])

  // Never auto-redirect: a prefetching scanner would use up the token.
  // useEffect(() => {
  //   handleRedirect()
  // }, [handleRedirect])

  return (
    <Container
      subtitle="Click the button below to complete your sign-in process."
      title={title}
    >
      <Button disabled={loading} onClick={handleRedirect}>
        {buttonLabel}
      </Button>
    </Container>
  )
}
