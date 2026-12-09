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

export async function getRoute(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url)
  const token_hash = searchParams.get("token_hash")
  const type = searchParams.get("type") as EmailOtpType | null

  if (token_hash && type) {
    const supabase = await createClient()

    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type,
    })
    if (error) {
      // redirect the user to an error page with some instructions
      redirect(errorPath(error.message))
    }
    // A magic link goes where the browser that asked for it was headed: the
    // cookie the sign-in flow set, never a parameter of the link. A reset, an
    // invite or a signup confirmation (`email`) keeps its own destination.
    let requested: string | undefined
    if (type === "magiclink") {
      const cookieStore = await cookies()
      requested = cookieStore.get(SIGN_IN_NEXT_COOKIE)?.value
      if (requested !== undefined) {
        // Spent: a later link opened here must not follow it.
        cookieStore.delete(SIGN_IN_NEXT_COOKIE)
      }
    }
    // Only a path on this app: a `next` that leaves it would be an open
    // redirect, signed in.
    redirect(
      safeNextPath(requested, appOrigins(origin)) ?? defaultNexts[type] ?? "/"
    )
  }

  // redirect the user to an error page with some instructions
  redirect(errorPath("No token hash or type"))
}
