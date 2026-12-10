import { getIsolationScope, withIsolationScope } from "@sentry/core"
import type { ErrorEvent, EventHint } from "@sentry/nextjs"
import { wrapMcpServerWithSentry } from "@sentry/nextjs"
import { describe, expect, it, vi } from "vitest"
import { mcpSentryOptions, monitorMcpServer } from "./mcp"

// The real scope, which `@sentry/nextjs` re-exports from core.
vi.mock("@sentry/nextjs", async () => ({
  getIsolationScope: (await import("@sentry/core")).getIsolationScope,
  wrapMcpServerWithSentry: vi.fn(),
}))

const SECRET = "stored-value-6f1c2e"

const caller = { claims: { sub: "user-1" }, clientId: "client-1" }

/** An error a tool threw, as Sentry's MCP instrumentation reports it. */
const toolError = (request: ErrorEvent["request"] = {}): ErrorEvent => ({
  breadcrumbs: [
    { category: "console", message: `Loaded ${SECRET}` },
    { category: "fetch", message: "GET /api/health" },
  ],
  exception: {
    values: [
      {
        mechanism: {
          data: { tool_name: "find_record" },
          handled: false,
          type: "auto.mcp",
        },
        type: "Error",
        value: `Failed query: select 1 params: ${SECRET}`,
      },
    ],
  },
  extra: { __serialized__: { name: SECRET } },
  request: { data: `{"arguments":"${SECRET}"}`, ...request },
  type: undefined,
})

/** A query error, with the database's SQLSTATE on its cause. */
const queryError = (code: string): EventHint => ({
  originalException: Object.assign(new Error("Failed query"), {
    cause: Object.assign(new Error(`duplicate key (${SECRET})`), { code }),
  }),
})

const { beforeSend, beforeSendSpan } = mcpSentryOptions

describe("monitorMcpServer", () => {
  it("turns off recording of tool inputs and results", () => {
    const server = {}
    monitorMcpServer(server, caller)

    expect(wrapMcpServerWithSentry).toHaveBeenCalledWith(server, {
      recordInputs: false,
      recordOutputs: false,
    })
  })

  it("scrubs the request's errors and names the tool, the client and the user", () => {
    const scope = withIsolationScope(() => {
      monitorMcpServer({}, caller)
      return getIsolationScope().getScopeData()
    })
    const [scrub] = scope.eventProcessors
    const event = scrub?.(toolError(), queryError("23505")) as ErrorEvent

    expect(JSON.stringify(event)).not.toContain(SECRET)
    expect(event.tags).toEqual({ "mcp.tool": "find_record", sqlstate: "23505" })
    expect(event.breadcrumbs).toEqual([
      { category: "fetch", message: "GET /api/health" },
    ])
    expect(scope.tags).toEqual({ "mcp.client_id": "client-1" })
    expect(scope.attributes).toEqual({ "mcp.client_id": "client-1" })
    expect(scope.user).toEqual({ id: "user-1" })
  })
})

describe("mcpSentryOptions", () => {
  // Thrown before `monitorMcpServer` runs, while the route checks the token.
  it.each([
    ["its URL", toolError({ url: "https://app.example.com/mcp" })],
    [
      "its URL with a trailing slash",
      toolError({ url: "https://app.example.com/mcp/?session=1" }),
    ],
    [
      "the path Next.js reports",
      { ...toolError(), contexts: { nextjs: { request_path: "/mcp" } } },
    ],
    ["its transaction", { ...toolError(), transaction: "POST /mcp" }],
  ])("scrubs an /mcp error found by %s", (_, event) => {
    const scrubbed = beforeSend(event, queryError("42501"))

    expect(JSON.stringify(scrubbed)).not.toContain(SECRET)
    expect(scrubbed.tags).toMatchObject({ sqlstate: "42501" })
  })

  it.each([
    "https://app.example.com/mcp-servers",
    "https://app.example.com/sign-in?next=/mcp",
  ])("leaves another route's error alone: %s", (url) => {
    const event = toolError({ url })

    expect(JSON.stringify(beforeSend(event, queryError("23505")))).toContain(
      SECRET
    )
  })

  // A function's `RAISE` carries its own code, which is still the database's.
  it.each(["P0001", "PT402"])("tags the raised SQLSTATE %s", (code) => {
    const event = toolError({ url: "https://app.example.com/mcp" })

    expect(beforeSend(event, queryError(code)).tags).toMatchObject({
      sqlstate: code,
    })
  })

  // An errno code is no SQLSTATE: a system error is not a database error.
  it.each(["EPIPE", "E2BIG"])("tags no SQLSTATE for errno %s", (code) => {
    const event = toolError({ url: "https://app.example.com/mcp" })

    expect(beforeSend(event, queryError(code)).tags).not.toHaveProperty(
      "sqlstate"
    )
  })

  const span = (attributes: Record<string, unknown>) =>
    beforeSendSpan({
      attributes: { "http.request.body.data": SECRET, ...attributes },
      is_segment: false,
      name: "span",
      span_id: "1",
      start_timestamp: 0,
      status: "ok",
      trace_id: "1",
    }).attributes

  // Spans are streamed, so the event processors never see them.
  it.each([
    ["the client id monitorMcpServer sets", { "mcp.client_id": "client-1" }],
    ["an MCP operation", { "sentry.op": "mcp.server" }],
    ["its URL", { "url.full": "https://app.example.com/mcp?x=1" }],
  ])(
    "drops the request body from an /mcp span found by %s",
    (_, attributes) => {
      expect(span(attributes)).not.toHaveProperty("http.request.body.data")
    }
  )

  it("keeps another span's request body", () => {
    expect(span({ "url.full": "https://app.example.com/mcp-servers" })).toEqual(
      expect.objectContaining({ "http.request.body.data": SECRET })
    )
  })
})
