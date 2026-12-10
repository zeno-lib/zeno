import type { EmailOtpType } from "@supabase/supabase-js"
import { createClient } from "@zeno-lib/supabase/next-server"
import type { Route } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import type { NextRequest } from "next/server"
import { appOrigins } from "./app-origins"
import { errorPath } from "./error-path"
import { safeNextPath } from "./safe-next-path"
import { decodeSignInNext, SIGN_IN_NEXT_COOKIE } from "./sign-in-next"

const defaultNexts: Record<EmailOtpType, Route> = {
  email: "/",
  email_change: "/",
  invite: "/reset-password",
  magiclink: "/",
  recovery: "/reset-password",
  signup: "/reset-password",
}

const SIGN_IN_TYPES = new Set<EmailOtpType>(["email", "magiclink"])

// The `next` kept for `email`, spent so a later link opened here doesn't
// follow it. A link for another account leaves it to its own.
async function takeSignInNext(email: string | undefined) {
  const cookieStore = await cookies()
  const next = decodeSignInNext(
    cookieStore.get(SIGN_IN_NEXT_COOKIE)?.value,
    email
  )
  if (next !== null) {
    cookieStore.delete(SIGN_IN_NEXT_COOKIE)
  }
  return next
}

export async function getRoute(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url)
  const token_hash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null

  if (token_hash && type) {
    const supabase = await createClient()

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash,
      type,
    })
    if (error) {
      // redirect the user to an error page with some instructions
      redirect(errorPath(error.message))
    }
    // A sign-in link (`magiclink`, or `email` as Supabase now names it) goes
    // where the browser that asked for it was headed: the cookie the sign-in
    // flow set for that account, never a parameter of the link. A reset or an
    // invite keeps its own destination.
    const requested = SIGN_IN_TYPES.has(type)
      ? await takeSignInNext(data.user?.email)
      : null
    // Only a path on this app: a `next` that leaves it would be an open
    // redirect, signed in.
    redirect(
      safeNextPath(requested, appOrigins(origin)) ?? defaultNexts[type] ?? "/"
    )
  }

  // redirect the user to an error page with some instructions
  redirect(errorPath("No token hash or type"))
}
