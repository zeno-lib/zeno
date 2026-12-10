# @zeno-lib/sentry

## 0.2.0

### Minor Changes

- 2fca689: Keep IP addresses and AI payloads out of Sentry, and monitor an MCP route without its user data.
  
  - `sharedOptions()` now sends the value of allowlisted headers only (`accept`, `content-type`, `mcp-protocol-version`, `next-action`, `user-agent`, `x-vercel-id`), with a new `allowedHeaders` option to replace the list and the default exported as `DEFAULT_ALLOWED_HEADERS`. It turns off `userInfo`, so no IP address or location is collected, and the recording of AI and MCP inputs and outputs (`dataCollection.genAI` and `dataCollection.mcp`).
  - New `@zeno-lib/sentry/mcp` entry. `monitorMcpServer` is `createMcpRoute`'s `setup`: it traces each tool call without its input or result, scrubs the request's error events (exception messages, request body, thrown objects' fields, console breadcrumbs), tags the tool that threw, a database error's SQLSTATE and the OAuth client, and names the user by id only. `mcpSentryOptions`, spread into the Node.js config, drops the request body from the route's spans and scrubs an error the route throws before `setup` runs.
  
  Migration: `@sentry/nextjs` 11.9 or later is required, the first release with `dataCollection.mcp`. Headers outside the allowlist now reach Sentry as `[Filtered]`, and events carry no IP address. To keep a header, pass `sharedOptions({ allowedHeaders: [...DEFAULT_ALLOWED_HEADERS, "x-request-id"] })`. To collect IP addresses again, set `dataCollection: { ...shared.dataCollection, userInfo: true }` after the spread.

## 0.1.0

### Minor Changes

- c9c48c4: New package: the Sentry setup a Next.js app shares across its browser, Node.js and edge configs, on `@sentry/nextjs` 11.
  
  - `sharedOptions({ enabled, deniedQueryParams })` from `@zeno-lib/sentry/options` returns the options to spread first in each `Sentry.init`. Reporting is on only when `NEXT_PUBLIC_ENVIRONMENT` is `production`, unless you pass `enabled`. Stack frame variables are off, because minified server bundles hide a secret's name from the SDK's filter. The PKCE `code` query param is filtered on top of the SDK's own list. In the browser, network failures that got no answer (`Failed to fetch`, `Load failed` and their Firefox and Safari wordings) are dropped. Every request is traced (`tracesSampleRate: 1`) until you set your own rate.
  - `onRequestError` from `@zeno-lib/sentry/request-error` replaces `Sentry.captureRequestError` in `instrumentation.ts` and tags the event with the Next.js `digest`.
  - `groupServerReportedErrors` from `@zeno-lib/sentry/before-send` is a browser `beforeSend`. It tags the redacted browser copy of a server error with the same `digest`, so `digest:<value>` finds both events, and groups the copies by page so they keep their replay without opening a duplicate issue. A fingerprint the app set wins, and Next.js control flow (`redirect()`, `notFound()`, `forbidden()`, `unauthorized()`) is left to default grouping.
