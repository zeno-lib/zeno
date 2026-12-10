---
"@zeno-lib/sentry": minor
---

Keep IP addresses and AI payloads out of Sentry, and monitor an MCP route without its user data.

- `sharedOptions()` now sends the value of allowlisted headers only (`accept`, `content-type`, `mcp-protocol-version`, `next-action`, `user-agent`, `x-vercel-id`), with a new `allowedHeaders` option to replace the list and the default exported as `DEFAULT_ALLOWED_HEADERS`. It turns off `userInfo`, so no IP address or location is collected, and the recording of AI and MCP inputs and outputs (`dataCollection.genAI` and `dataCollection.mcp`).
- New `@zeno-lib/sentry/mcp` entry. `monitorMcpServer` is `createMcpRoute`'s `setup`: it traces each tool call without its input or result, scrubs the request's error events (exception messages, request body, thrown objects' fields, console breadcrumbs), tags the tool that threw, a database error's SQLSTATE and the OAuth client, and names the user by id only. `mcpSentryOptions`, spread into the Node.js config, drops the request body from the route's spans and scrubs an error the route throws before `setup` runs.

Migration: `@sentry/nextjs` 11.9 or later is required, the first release with `dataCollection.mcp`. Headers outside the allowlist now reach Sentry as `[Filtered]`, and events carry no IP address. To keep a header, pass `sharedOptions({ allowedHeaders: [...DEFAULT_ALLOWED_HEADERS, "x-request-id"] })`. To collect IP addresses again, set `dataCollection: { ...shared.dataCollection, userInfo: true }` after the spread.
