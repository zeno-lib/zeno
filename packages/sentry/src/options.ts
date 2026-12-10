import type { init } from "@sentry/nextjs"

/** The options `Sentry.init` takes, in every runtime. */
export type SentryOptions = NonNullable<Parameters<typeof init>[0]>

export type SharedOptionsConfig = {
  /**
   * Request and response headers whose value is sent. Any other header keeps
   * its name, and its value becomes `[Filtered]`. A header matches when it
   * contains an entry, ignoring case. Defaults to `accept`, `content-type`,
   * `mcp-protocol-version`, `next-action`, `user-agent` and `x-vercel-id`: the
   * rest carry addresses (`x-forwarded-for`, `x-real-ip`, `x-vercel-ip-*`),
   * cookies and tokens. Passing a list replaces the default: spread
   * `DEFAULT_ALLOWED_HEADERS` to add to it.
   */
  allowedHeaders?: readonly string[]
  /**
   * Whether this runtime sends events to Sentry. Defaults to
   * `process.env.NEXT_PUBLIC_ENVIRONMENT === "production"`, so development,
   * test, CI and preview builds stay quiet. `NODE_ENV` can't tell them apart:
   * `next build` and `next start` always run as `production`.
   */
  enabled?: boolean
  /**
   * URL query parameters whose value is replaced with `[Filtered]`, on top of
   * the SDK's own list. A key matches when it contains an entry, ignoring case.
   * Defaults to `["code"]`, the PKCE auth code on sign-in links, which no SDK
   * snippet matches. Passing a list replaces the default.
   */
  deniedQueryParams?: readonly string[]
}

/**
 * A browser `fetch` that got no answer: the network dropped, the laptop woke
 * from sleep, the page unloaded. No change to the code can fix one, so it is
 * not reported. Chrome, Firefox and Safari each word it differently, Sentry's
 * fetch instrumentation appends the request's host, and supabase-js
 * rethrows it under its own error type with the same message. A server that
 * answers with an error status resolves `fetch`, so it is still reported. The
 * cost: a CORS or CSP block fails the same way, and is dropped too.
 */
const NETWORK_FAILURE =
  /^(?:TypeError: )?(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.|The network connection was lost\.|The Internet connection appears to be offline\.)(?: \(.+\))?$/u

/**
 * The headers `sharedOptions` sends by default. Spread it to add one:
 * `sharedOptions({ allowedHeaders: [...DEFAULT_ALLOWED_HEADERS, "x-request-id"] })`.
 */
export const DEFAULT_ALLOWED_HEADERS: readonly string[] = Object.freeze([
  "accept",
  "content-type",
  "mcp-protocol-version",
  "next-action",
  "user-agent",
  "x-vercel-id",
])

/**
 * Options every runtime (browser, Node.js, edge) shares. Spread them first in
 * each `Sentry.init`, so a key set after the spread wins.
 *
 * `dataCollection` keeps secrets, addresses and AI payloads out. Headers,
 * cookies and query params whose key contains a snippet such as `auth`,
 * `token`, `session` or `key` are always filtered by the SDK, whatever this
 * says. Other request data is collected, and denied key by key as it shows up
 * in Sentry.
 */
export function sharedOptions({
  allowedHeaders = DEFAULT_ALLOWED_HEADERS,
  deniedQueryParams = ["code"],
  enabled = process.env.NEXT_PUBLIC_ENVIRONMENT === "production",
}: SharedOptionsConfig = {}) {
  return {
    dataCollection: {
      // An AI tool's inputs and results are user data, and the SDK records them
      // by default, for every `McpServer` it instruments on its own too.
      genAI: { inputs: false, outputs: false },
      // Copies, so a config that edits a list leaves the caller's alone.
      httpHeaders: { allow: [...allowedHeaders] },
      mcp: { inputs: false, outputs: false },
      // The SDK filters local variables by name, but production server bundles
      // are minified, so a secret held in a local would go out under a mangled
      // name.
      stackFrameVariables: false,
      urlQueryParams: { deny: [...deniedQueryParams] },
      // No IP address or location for anyone. `setUser` still names the user.
      userInfo: false,
    },
    enabled,
    // Only a browser `fetch` fails with these words. On the server they could
    // only match an app's own error, whose browser copy is redacted, so it would
    // reach Sentry from neither side.
    ignoreErrors: typeof window === "undefined" ? [] : [NETWORK_FAILURE],
    tracesSampleRate: 1,
  } satisfies SentryOptions
}
