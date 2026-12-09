import type { SupabaseClient } from "@supabase/supabase-js"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@zeno-lib/test/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.fn()
const toastError = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}))
vi.mock("sonner", () => ({
  toast: { error: toastError, message: vi.fn() },
}))

const { AuthProvider, useAuthForm } = await import("../src/components/context")

const MagicLinkForm = () => {
  const { handleSubmit, refusedEmail, setEmail } = useAuthForm()
  return (
    <form onSubmit={handleSubmit("sign-in-magic-link")}>
      <input aria-label="email" onChange={(e) => setEmail(e.target.value)} />
      <button type="submit">Send</button>
      {refusedEmail && <p>refused {refusedEmail}</p>}
    </form>
  )
}

const failingWith = (code: string) =>
  ({
    auth: {
      signInWithOtp: () =>
        Promise.resolve({ error: { code, message: `Auth says ${code}` } }),
    },
  }) as unknown as SupabaseClient

// Supabase's answer when `shouldCreateUser: false` meets an unknown email.
const refusingSupabase = failingWith("otp_disabled")

const submit = (
  onMagicLinkRefused?: (email: string) => boolean | undefined,
  supabase = refusingSupabase
) => {
  render(
    <AuthProvider onMagicLinkRefused={onMagicLinkRefused} supabase={supabase}>
      <MagicLinkForm />
    </AuthProvider>
  )
  fireEvent.change(screen.getByLabelText("email"), {
    target: { value: "nobody@example.com" },
  })
  fireEvent.click(screen.getByText("Send"))
}

describe("a magic link refused for an unknown email", () => {
  afterEach(cleanup)
  beforeEach(() => {
    push.mockReset()
    toastError.mockReset()
  })

  it("looks like a sent link, so the form reveals no account", async () => {
    submit()
    await waitFor(() => expect(push).toHaveBeenCalledWith("/email-sent"))
    expect(toastError).not.toHaveBeenCalled()
  })

  it("answers the per-address email limit, which only an account reaches, the same way", async () => {
    submit(undefined, failingWith("over_email_send_rate_limit"))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/email-sent"))
    expect(toastError).not.toHaveBeenCalled()
  })

  it("stays on the form only when the app asks to", async () => {
    const onMagicLinkRefused = vi.fn(() => true)
    submit(onMagicLinkRefused)
    await screen.findByText("refused nobody@example.com")
    expect(onMagicLinkRefused).toHaveBeenCalledWith("nobody@example.com")
    expect(push).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })
})
