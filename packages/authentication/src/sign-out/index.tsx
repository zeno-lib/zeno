"use client"

import { createClient } from "@zeno-lib/supabase/next-client"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { toast } from "sonner"
import { Spinner } from "@/components/ui/spinner"

/**
 * Signs the user out, then goes to `/sign-in`. It needs no `AuthProvider`, so
 * mount it on any route, inside the auth group or not.
 */
export function SignOut() {
  const router = useRouter()

  // In an effect, so it runs once in the browser rather than on every render
  // and in the prerender.
  useEffect(() => {
    createClient()
      .auth.signOut()
      .then(({ error }) => {
        // The session is still there: leaving for `/sign-in` would only bounce
        // the user back in, believing they signed out.
        if (error) {
          toast.error(error.message)
          return
        }
        router.push("/sign-in")
      })
  }, [router])

  return (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  )
}
