import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { sharedOptions } from "./options"

// The SDK drops an event when a pattern matches its exception's value.
const isIgnored = (value: string) =>
  sharedOptions().ignoreErrors.some((pattern) => pattern.test(value))

describe("ignoreErrors", () => {
  describe("in the browser", () => {
    beforeEach(() => {
      vi.stubGlobal("window", {})
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it.each([
      "Failed to fetch",
      // Sentry's fetch instrumentation appends the request's host.
      "Failed to fetch (abcd.supabase.co)",
      "Load failed",
      "NetworkError when attempting to fetch resource.",
      "The network connection was lost.",
      "TypeError: Failed to fetch",
    ])("drops a fetch that got no answer: %s", (value) => {
      expect(isIgnored(value)).toBe(true)
    })

    it.each([
      "Failed to fetch the project's documents",
      "Query selectProjectQuery failed with status 500",
      "x.map is not a function",
    ])("reports anything else: %s", (value) => {
      expect(isIgnored(value)).toBe(false)
    })
  })

  // The browser copy of a server error is redacted, so a server error worded
  // like a network failure would reach Sentry from neither side.
  it("reports a server error worded like a network failure", () => {
    expect(isIgnored("Failed to fetch")).toBe(false)
  })
})

describe("enabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // `next start` runs as `production` in CI and on previews too, so only the
  // app's own environment variable may turn reporting on.
  it("stays off unless the environment is production", () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "preview")

    expect(sharedOptions().enabled).toBe(false)
  })

  it("turns on in production", () => {
    vi.stubEnv("NEXT_PUBLIC_ENVIRONMENT", "production")

    expect(sharedOptions().enabled).toBe(true)
  })
})
