import type { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const exchangeCodeForSession = vi.fn()

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
}))
vi.mock("@zeno-lib/supabase/next-server", () => ({
  createClient: () => Promise.resolve({ auth: { exchangeCodeForSession } }),
}))

const { getRoute } = await import("../src/callback/index")

const redirectOf = (url: string) =>
  getRoute({ url } as NextRequest).then(
    () => null,
    (error: Error) => error.message.replace("redirect:", "")
  )

describe("callback getRoute", () => {
  beforeEach(() => {
    exchangeCodeForSession.mockReset()
    exchangeCodeForSession.mockResolvedValue({ error: null })
  })

  it("follows a next on the app", async () => {
    expect(
      await redirectOf(
        "https://app.example.com/auth/callback?code=c&next=/a?b=1"
      )
    ).toBe("/a?b=1")
  })

  it("ignores a next on another site", async () => {
    expect(
      await redirectOf(
        "https://app.example.com/auth/callback?code=c&next=https://evil.example"
      )
    ).toBe("/")
    expect(
      await redirectOf(
        "https://app.example.com/auth/callback?code=c&next=//evil.example"
      )
    ).toBe("/")
  })

  it("sends a refused sign-in to the error page without a session", async () => {
    expect(
      await redirectOf(
        "https://app.example.com/auth/callback?error=access_denied&error_description=Domain%20%26%20more&code=c"
      )
    ).toBe("/error?error=Domain+%26+more")
    expect(exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it("sends a failed exchange to the error page", async () => {
    exchangeCodeForSession.mockResolvedValue({
      error: { message: "invalid flow state" },
    })
    expect(
      await redirectOf("https://app.example.com/auth/callback?code=c&next=/a")
    ).toBe("/error?error=invalid+flow+state")
  })
})
