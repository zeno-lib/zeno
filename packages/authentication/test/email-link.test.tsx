import type { SupabaseClient } from "@supabase/supabase-js"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@zeno-lib/test/testing-library"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.fn()
const verifyOtp = vi.fn()

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
  useRouter: () => ({ push }),
}))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), message: vi.fn() } }))
// The request's cookies are this browser's jar, decoded as Next does, and the
// response's apply to it.
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      delete: (name: string) => {
        // biome-ignore lint/suspicious/noDocumentCookie: jsdom's cookie jar
        document.cookie = `${name}=; Max-Age=0; Path=/`
      },
      get: (name: string) => {
        const value = document.cookie
          .split("; ")
          .find((cookie) => cookie.startsWith(`${name}=`))
          ?.slice(name.length + 1)
        return value === undefined
          ? undefined
          : { name, value: decodeURIComponent(value) }
      },
    }),
}))
vi.mock("@zeno-lib/supabase/next-server", () => ({
  createClient: () => Promise.resolve({ auth: { verifyOtp } }),
}))

const { AuthProvider, useAuthForm } = await import("../src/components/context")
const { getRoute } = await import("../src/confirm/index")

const { origin } = globalThis.location

const signedIn = (email: string) => ({ data: { user: { email } }, error: null })

const clearCookies = () => {
  for (const cookie of document.cookie.split("; ")) {
    const [name] = cookie.split("=")
    // biome-ignore lint/suspicious/noDocumentCookie: jsdom's cookie jar
    document.cookie = `${name}=; Max-Age=0; Path=/`
  }
}

const Form = ({
  view,
}: {
  view: "sign-in-magic-link" | "recover-password"
}) => {
  const { handleSubmit, setEmail } = useAuthForm()
  return (
    <form onSubmit={handleSubmit(view)}>
      <input aria-label="email" onChange={(e) => setEmail(e.target.value)} />
      <button type="submit">Send</button>
    </form>
  )
}

const signInWithOtp = vi.fn()
const resetPasswordForEmail = vi.fn()
const supabase = {
  auth: { resetPasswordForEmail, signInWithOtp },
} as unknown as SupabaseClient

/** Requests a link from `page` and returns the redirect Auth was given. */
const request = async (
  view: "sign-in-magic-link" | "recover-password",
  page: string,
  appBaseUrl?: string
) => {
  cleanup()
  push.mockClear()
  globalThis.history.replaceState(null, "", page)
  render(
    <AuthProvider appBaseUrl={appBaseUrl} supabase={supabase}>
      <Form view={view} />
    </AuthProvider>
  )
  fireEvent.change(screen.getByLabelText("email"), {
    target: { value: "user@example.com" },
  })
  fireEvent.click(screen.getByText("Send"))
  if (view === "sign-in-magic-link") {
    await waitFor(() => expect(push).toHaveBeenCalledWith("/email-sent"))
    return signInWithOtp.mock.lastCall?.[0].options.emailRedirectTo
  }
  await waitFor(() => expect(resetPasswordForEmail).toHaveBeenCalled())
  return resetPasswordForEmail.mock.lastCall?.[1].redirectTo
}

/** Where `confirm` sends this browser for `link`, with its cookies. */
const confirm = (link: string) =>
  getRoute(
    new NextRequest(link, { headers: { cookie: document.cookie } })
  ).then(
    () => null,
    (error: Error) => error.message.replace("redirect:", "")
  )

describe("an email link", () => {
  afterEach(() => {
    cleanup()
    clearCookies()
  })
  beforeEach(() => {
    push.mockReset()
    signInWithOtp.mockReset().mockResolvedValue({ error: null })
    resetPasswordForEmail.mockReset().mockResolvedValue({ error: null })
    verifyOtp.mockReset().mockResolvedValue(signedIn("user@example.com"))
  })

  it("is built on the requesting app's bare base URL, whatever next the page has", async () => {
    expect(
      await request("sign-in-magic-link", "/sign-in?next=/oauth/consent")
    ).toBe(origin)
    cleanup()
    expect(
      await request(
        "recover-password",
        "/recover-password",
        "https://admin.example.com/"
      )
    ).toBe("https://admin.example.com")
  })

  it("follows the sign-in page's next once it signs in, in the browser that asked", async () => {
    // `;` and `&` would cut a raw cookie value short.
    const next = "/a;b?c=1&d=2"
    await request(
      "sign-in-magic-link",
      `/sign-in?next=${encodeURIComponent(next)}`
    )
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      next
    )
    // Spent: a later link opened here doesn't follow it.
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/"
    )
  })

  it("follows it only for the account the link was sent to", async () => {
    await request("sign-in-magic-link", "/sign-in?next=/a")
    verifyOtp.mockResolvedValueOnce(signedIn("someone-else@example.com"))
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/"
    )
    // Nor spends it: the link it was kept for still follows it.
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/a"
    )
  })

  it("refuses a next that leaves the app", async () => {
    // biome-ignore lint/suspicious/noDocumentCookie: a forged cookie
    document.cookie = `sign_in_next=${encodeURIComponent(JSON.stringify(["user@example.com", "//evil.example"]))}; Path=/`
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/"
    )
    // A `next` in the link itself is never followed: anyone can edit a link.
    expect(
      await confirm(
        `${origin}/confirm?token_hash=h&type=magiclink&next=/elsewhere`
      )
    ).toBe("/")
  })

  it("keeps other links on their own destination, and only a new magic link replaces the pending next", async () => {
    await request("sign-in-magic-link", "/sign-in?next=/a")
    expect(await confirm(`${origin}/confirm?token_hash=h&type=recovery`)).toBe(
      "/reset-password"
    )
    // A sign-in request with too many emails sent no new link, so the one
    // pending keeps its next.
    signInWithOtp.mockResolvedValueOnce({
      error: { code: "over_email_send_rate_limit", message: "limit" },
    })
    await request("sign-in-magic-link", "/sign-in")
    // A reset request sends no magic link, so the pending one keeps its next.
    await request("recover-password", "/recover-password")
    // A failed link doesn't spend it either.
    verifyOtp.mockResolvedValueOnce({ error: { message: "expired" } })
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/error?error=expired"
    )
    // `email` is what Supabase's own templates now call a magic link.
    expect(await confirm(`${origin}/confirm?token_hash=h&type=email`)).toBe(
      "/a"
    )
    // A new magic link from a page without next goes to the default.
    await request("sign-in-magic-link", "/sign-in?next=/a")
    await request("sign-in-magic-link", "/sign-in")
    expect(await confirm(`${origin}/confirm?token_hash=h&type=magiclink`)).toBe(
      "/"
    )
  })
})
