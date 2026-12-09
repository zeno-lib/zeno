import type { EmailOtpType } from "@supabase/supabase-js"
import { createClient } from "@zeno-lib/supabase/next-server"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import type { NextRequest } from "next/server"
import { appOrigins } from "./app-origins"
import { errorPath } from "./error-path"
import { safeNextPath } from "./safe-next-path"
import { SIGN_IN_NEXT_COOKIE } from "./sign-in-next"

const defaultNexts: Record<EmailOtpType, string> = {
  email: "/",
  email_change: "/",
  invite: "/reset-password",
  magiclink: "/",
  recovery: "/reset-password",
  signup: "/reset-password",
}

// The links that sign the user in. A reset or an invite link keeps its own
// destination, even when a sign-in request left a `next` behind.
const SIGN_IN_TYPES = new Set<EmailOtpType>(["email", "magiclink"])

export async function getRoute(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url)
  const token_hash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null
  // A sign-in link goes where the browser that asked for it was headed: the
  // cookie the sign-in flow set, never a parameter of the link. Only a path on
  // this app: a `next` that leaves it would be an open redirect, signed in.
  const requested =
    type && SIGN_IN_TYPES.has(type)
      ? safeNextPath(
          request.cookies.get(SIGN_IN_NEXT_COOKIE)?.value,
          appOrigins(origin)
        )
      : null
  const next = requested ?? (type && defaultNexts[type]) ?? "/"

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
      // Spent: a later link opened here must not follow it.
      ;(await cookies()).delete(SIGN_IN_NEXT_COOKIE)
      // redirect user to specified redirect URL or root of app
      redirect(next)
    }
  }

  // redirect the user to an error page with some instructions
  redirect(errorPath("No token hash or type"))
}
