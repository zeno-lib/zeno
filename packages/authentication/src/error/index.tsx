import { createClient } from "@zeno-lib/supabase/next-server"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Container } from "../components/container"

const isExpiredLinkError = (error?: string) =>
  error === "Email link is invalid or has expired"

export async function ErrorContainer({
  error,
  onError,
}: {
  /** The `error` query parameter the page was opened with. */
  error?: string
  /**
   * Reports an unexpected error, such as to Sentry. An expired link is the
   * user's to fix, and the page says how, and a visit without an `error` has
   * nothing to report, so neither is. The message comes from the URL, so anyone
   * can craft it: filter what you count, such as a user who cancelled at the
   * provider (`access_denied`).
   */
  onError?: (error: Error) => void
}) {
  if (error && !isExpiredLinkError(error)) {
    // Wrapped in an Error, so a tracker groups and titles it by message.
    onError?.(new Error(error))
  }
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const isSignedIn = !!user

  // If the user is signed in but the link is expired, redirect to home
  if (isSignedIn && isExpiredLinkError(error)) {
    redirect("/")
  }

  const signInHref = user?.email
    ? (`/sign-in?email=${encodeURIComponent(user.email)}` as const)
    : "/sign-in"

  return (
    <Container
      subtitle={
        isExpiredLinkError(error)
          ? "For security reasons, our links are only valid once and for a limited time, make sure you have used the last one you received, or request a new one"
          : "An unexpected error occurred."
      }
      // The message comes from the URL, so it never makes the title: a crafted
      // link could put any words there.
      title={
        isExpiredLinkError(error)
          ? "This link has expired"
          : "Sorry, something went wrong"
      }
    >
      {error && !isExpiredLinkError(error) && (
        <p className="break-words text-muted-foreground text-sm">
          Details: <code>{error}</code>
        </p>
      )}
      <div className="space-y-3">
        <div className="flex flex-col gap-2 md:flex-row">
          {isSignedIn ? (
            <>
              <Button
                className="md:flex-1"
                render={<Link href="/">Go back home</Link>}
                variant="outline"
              />
              <Button
                className="md:flex-1"
                render={<Link href="/sign-out">Sign out</Link>}
                variant="outline"
              />
            </>
          ) : (
            <Button
              className="md:flex-1"
              render={
                <Link href={signInHref}>
                  {isExpiredLinkError(error)
                    ? "Request a new one"
                    : "Try again"}
                </Link>
              }
              variant="outline"
            />
          )}
        </div>
      </div>
    </Container>
  )
}
