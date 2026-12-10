import type { ErrorEvent, Event, EventHint } from "@sentry/nextjs"
import { getIsolationScope, wrapMcpServerWithSentry } from "@sentry/nextjs"
import type { SentryOptions } from "./options"

/**
 * The caller a bearer-token MCP route resolves, as `@zeno-lib/db`'s
 * `BearerContext` holds it.
 */
type McpCaller = {
  readonly claims: { readonly sub?: string }
  readonly clientId: string
}

/**
 * Five digits or capitals, with a digit, which also takes a custom code a
 * function raises (`P0001`, `PT402`). Errno codes (`EPIPE`, `E2BIG`) start with
 * an `E`, which no Postgres class does.
 */
const SQLSTATE = /^(?!E)(?=.*\d)[\dA-Z]{5}$/u

const REMOVED_MESSAGE = "(removed: an /mcp error can hold client data)"

/** The SQLSTATE of the error or one of its causes, which holds no data. */
const findSqlState = (error: unknown, depth = 0): string | undefined => {
  if (typeof error !== "object" || error === null || depth > 5) {
    return
  }
  if (
    "code" in error &&
    typeof error.code === "string" &&
    SQLSTATE.test(error.code)
  ) {
    return error.code
  }
  return "cause" in error ? findSqlState(error.cause, depth + 1) : undefined
}

/** The tool Sentry's MCP instrumentation names on an error it caught in one. */
const toolOf = (event: Event) =>
  event.exception?.values
    ?.map(({ mechanism }) => mechanism?.data?.tool_name)
    .find((tool) => typeof tool === "string")

/**
 * Keeps client data out of an `/mcp` error: the request body (the tool's
 * input), every exception message (a query error's carries its parameters, a
 * tool's can quote stored data), a thrown object's fields and console
 * breadcrumbs. Tags the tool that threw, and a database error's SQLSTATE.
 */
const scrubMcpEvent = <TEvent extends Event>(
  event: TEvent,
  hint: EventHint
): TEvent => {
  const tool = toolOf(event)
  const sqlState = findSqlState(hint.originalException)
  event.tags = {
    ...event.tags,
    ...(typeof tool === "string" && { "mcp.tool": tool }),
    ...(sqlState && { sqlstate: sqlState }),
  }
  if (event.request) {
    event.request.data = undefined
  }
  for (const exception of event.exception?.values ?? []) {
    exception.value = REMOVED_MESSAGE
  }
  // A thrown plain object lands here whole, as `__serialized__`.
  event.extra = undefined
  event.breadcrumbs = event.breadcrumbs?.filter(
    ({ category }) => category !== "console"
  )
  return event
}

/**
 * `setup` for `@zeno-lib/ai`'s `createMcpRoute`: the request's tool calls are
 * traced, and a tool that throws is reported, without its input or result (the
 * SDK instruments every `McpServer` on its own and records both by default).
 * Every event of the request is scrubbed, and carries the OAuth client and the
 * user id.
 * Sentry's MCP spans already name the tool and the method (`mcp.tool.name`,
 * `mcp.method.name`).
 * https://docs.sentry.io/platforms/javascript/guides/nextjs/mcp-monitoring/
 */
export function monitorMcpServer(server: object, caller: McpCaller) {
  wrapMcpServerWithSentry(server, { recordInputs: false, recordOutputs: false })
  const scope = getIsolationScope()
  scope.addEventProcessor(scrubMcpEvent)
  // A tag for its errors, an attribute for its spans.
  scope.setTag("mcp.client_id", caller.clientId)
  scope.setAttribute("mcp.client_id", caller.clientId)
  if (caller.claims.sub) {
    scope.setUser({ id: caller.claims.sub })
  }
}

/** A span as `beforeSendSpan` receives it. */
type StreamedSpan = Parameters<NonNullable<SentryOptions["beforeSendSpan"]>>[0]

const BODY_ATTRIBUTE = "http.request.body."

/**
 * A URL whose path ends in `/mcp`, with or without a trailing slash. The path
 * stops at the first `?` or `#`, so `/sign-in?next=/mcp` is not the route.
 */
const MCP_URL = /^[^?#]*\/mcp\/?(?:[?#]|$)/u

const isMcpUrl = (url: unknown) => typeof url === "string" && MCP_URL.test(url)

/**
 * Drops the request body Sentry copies onto an `/mcp` span: spans are
 * streamed, so no event processor sees them. A span is `/mcp`'s when
 * `monitorMcpServer` tagged it, the MCP instrumentation made it, or, for a
 * request refused before that, its URL says so.
 */
const scrubMcpSpan = ((span: StreamedSpan): StreamedSpan => {
  const { attributes } = span
  const op = attributes["sentry.op"]
  const isMcp =
    attributes["mcp.client_id"] !== undefined ||
    (typeof op === "string" && op.startsWith("mcp.")) ||
    isMcpUrl(attributes["url.full"])
  if (isMcp) {
    for (const name of Object.keys(attributes)) {
      if (name.startsWith(BODY_ATTRIBUTE)) {
        delete attributes[name]
      }
    }
  }
  return span
}) satisfies SentryOptions["beforeSendSpan"]

/**
 * Whether an error event is `/mcp`'s: by its URL, or, as Next's
 * `onRequestError` reports one, by its path or its transaction.
 */
const isMcpEvent = (event: Event) =>
  isMcpUrl(event.request?.url) ||
  isMcpUrl(event.contexts?.nextjs?.request_path) ||
  isMcpUrl(event.transaction)

/**
 * Scrubs an `/mcp` error that `monitorMcpServer` never saw: one thrown before
 * the route's `setup`, while it checks the token or the client.
 */
const scrubMcpError = ((event: ErrorEvent, hint: EventHint): ErrorEvent =>
  isMcpEvent(event)
    ? scrubMcpEvent(event, hint)
    : event) satisfies SentryOptions["beforeSend"]

/** For the Node.js server runtime of an app that serves `/mcp`. */
export const mcpSentryOptions = {
  beforeSend: scrubMcpError,
  beforeSendSpan: scrubMcpSpan,
} satisfies SentryOptions
