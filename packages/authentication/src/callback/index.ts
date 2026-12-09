import { createClient } from "@zeno-lib/supabase/next-server"
import type { Route } from "next"
import { redirect } from "next/navigation"
import type { NextRequest } from "next/server"
import { appOrigins } from "../confirm/app-origins"
import { errorPath } from "../confirm/error-path"
import { safeNextPath } from "../confirm/safe-next-path"

/**
 * Where an OAuth provider returns the user, through Supabase Auth: mount it
 * at `/auth/callback`. It exchanges the PKCE code for a session, then goes to
 * `next` when it is a path on this app, or `/`.
 */
export async function getRoute(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url)

  // The provider, or an Auth hook such as `before_user_created`, refused the
  // sign-in.
  const providerError =
    searchParams.get("error_description") || searchParams.get("error")
  if (providerError) {
    redirect(errorPath(providerError))
  }

  const code = searchParams.get("code")
  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) {
      redirect(errorPath(error.message))
    }
    redirect(
      (safeNextPath(searchParams.get("next"), appOrigins(origin)) ??
        "/") as Route
    )
  }

  redirect(errorPath("No code"))
}
