"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { getNextPath, useAuthForm } from "../components/context"
import type { OAuthMethod } from "./methods"

const GoogleMark = () => (
  <svg aria-hidden className="size-4" viewBox="0 0 24 24">
    <path
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      fill="#4285F4"
    />
    <path
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      fill="#34A853"
    />
    <path
      d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
      fill="#FBBC05"
    />
    <path
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      fill="#EA4335"
    />
  </svg>
)

const providerName = (provider: string) =>
  `${provider.charAt(0).toUpperCase()}${provider.slice(1)}`

export function OAuthButton({
  callbackPath,
  entry,
}: {
  callbackPath: string
  entry: OAuthMethod
}) {
  const { baseUrl, loading: formLoading, supabase } = useAuthForm()
  const [loading, setLoading] = useState(false)

  // Back from the provider, the browser may restore this page from its
  // back/forward cache, state included: free the button again.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(false)
      }
    }
    globalThis.addEventListener("pageshow", onPageShow)
    return () => globalThis.removeEventListener("pageshow", onPageShow)
  }, [])

  const fail = (message: string) => {
    toast.error(message)
    setLoading(false)
  }

  // On success the browser leaves for the provider, so the button stays loading.
  const handleClick = async () => {
    if (!supabase) {
      fail("Mount AuthProvider around the sign-in flow.")
      return
    }
    setLoading(true)
    try {
      // Read at click time, so the button needs no `Suspense`.
      // The origin the email flows send users back to, too.
      const redirectTo = new URL(callbackPath, baseUrl)
      const next = getNextPath()
      if (next) {
        redirectTo.searchParams.set("next", next)
      }
      const { error } = await supabase.auth.signInWithOAuth({
        options: {
          queryParams: entry.queryParams,
          redirectTo: redirectTo.toString(),
          scopes: entry.scopes,
        },
        provider: entry.method,
      })
      if (error) {
        fail(error.message)
      }
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <Button
      disabled={loading || formLoading}
      onClick={handleClick}
      type="button"
      variant="outline"
    >
      {entry.icon ?? (entry.method === "google" ? <GoogleMark /> : null)}
      {entry.label ?? `Continue with ${providerName(entry.method)}`}
    </Button>
  )
}
