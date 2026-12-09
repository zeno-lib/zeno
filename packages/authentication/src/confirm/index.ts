import type { EmailOtpType } from "@supabase/supabase-js"
import { createClient } from "@zeno-lib/supabase/next-server"
import type { Route } from "next"
import { redirect } from "next/navigation"
import type { NextRequest } from "next/server"
import { appOrigins } from "./app-origins"
import { errorPath } from "./error-path"
import { safeNextPath } from "./safe-next-path"

const defaultNexts: Record<EmailOtpType, string> = {
  email: "/",
  email_change: "/",
  invite: "/reset-password",
  magiclink: "/",
  recovery: "/reset-password",
  signup: "/reset-password",
}

export async function getRoute(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url)
  const token_hash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null
  // Only a path on this app: a `next` that leaves it would make the link an
  // open redirect, signed in.
  const next =
    safeNextPath(searchParams.get("next"), appOrigins(origin)) ??
    (type && defaultNexts[type]) ??
    "/"

  if (token_hash && type) {
    const supabase = await createClient()

    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type,
    })
    if (error) {
      // redirect the user to an error page with some instructions
      redirect(errorPath(error.message))
    } else {
      // redirect user to specified redirect URL or root of app
      redirect(next as Route)
    }
  }

  // redirect the user to an error page with some instructions
  redirect(errorPath("No token hash or type"))
}
