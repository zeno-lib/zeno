"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { Spinner } from "@/components/ui/spinner"
import { useAuthForm } from "../components/context"

export function SignOut() {
  const router = useRouter()
  const { supabase } = useAuthForm()

  // In an effect, so it runs once in the browser rather than on every render
  // and in the prerender.
  useEffect(() => {
    supabase.auth.signOut().then(() => router.push("/sign-in"))
  }, [router, supabase])

  return (
    <div className="flex h-full items-center justify-center">
      <Spinner />
    </div>
  )
}
