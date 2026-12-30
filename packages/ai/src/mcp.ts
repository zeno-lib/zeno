import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
} from "@modelcontextprotocol/server"
import type { AgentMutation, AgentQuery } from "./agent-definitions.ts"
import {
  checkAgentDefinitions,
  toInputParts,
  toOutputSchema,
} from "./agent-definitions.ts"
import type { CheckedInput, McpToolCall } from "./mcp-call.ts"
import { createCallReporting } from "./mcp-call.ts"
import type { McpApproval, McpMutationContext } from "./mcp-mutations.ts"
import { prepareMutations } from "./mcp-mutations.ts"
import { parseOutput } from "./parse-output.ts"

export type { ProposalRefusal } from "./approval-protocol.ts"
export {
  InputValidationError,
  type McpToolCall,
  type McpToolOutcome,
} from "./mcp-call.ts"
export {
  type McpApproval,
  type McpMutationContext,
  ProposalRefusedError,
  type UsedProposal,
} from "./mcp-mutations.ts"
export { OutputValidationError } from "./parse-output.ts"

export type McpRouteHandler = (request: Request) => Promise<Response>

export type McpRouteOptions<TContext> = {
  /** The server's name, as MCP clients show it. */
  name: string
  version: string
  /** Server instructions MCP clients may add to the model's context. */
  instructions?: string
  /** The queries to serve: `defineQuery` object-form exports. */
  queries: readonly AgentQuery<TContext>[]
  /**
   * Resolves the caller from its bearer token: `getBearerContext` from
   * `createRequestDb`. An `UnauthenticatedError` answers 401; anything else it
   * throws (Auth unreachable, say) propagates.
   */
  getContext: (request: Request) => Promise<TContext>
  /**
   * The public URL of this resource's protected resource metadata, for the
   * 401's `WWW-Authenticate` challenge, e.g.
   * `getOAuthProtectedResourceMetadataUrl(new URL(process.env.MCP_URL))`. Take
   * it from config, never from the request: behind a proxy or on `127.0.0.1`,
   * `request.url` names a host clients can't use. A function is resolved per
   * request, so a build without the variable can still import the route.
   */
  resourceMetadataUrl: string | (() => string)
  /**
   * Runs on each request's server after the tools are registered, with the
   * caller's context: register a resource or a tool of your own.
   */
  setup?: (server: McpServer, context: TContext) => void | Promise<void>
  /**
   * Runs once after each `tools/call` of one of `queries`, of a mutation's
   * propose tool and of `apply_change`, with the caller's context: whether it
   * succeeded, failed, or was refused for invalid input. For an audit log,
   * say: what to record from the call is yours to pick (from a paged query's
   * result, `items.length` and `total`).
   *
   * The call's output waits for it, so a record is written before the client
   * sees the output: on a serverless host, work left running after the
   * response may be frozen or dropped. Its time adds to every call's, so keep
   * it to one write and bound that write yourself (a statement timeout).
   * Whatever it throws goes to `onError`, and the client gets the same output.
   *
   * Not reported: a call naming a tool this route doesn't serve, which the MCP
   * SDK refuses before any of this route's code runs, and calls to the tools
   * `setup` registers, whose handlers are yours to instrument.
   */
  onToolCall?: (call: McpToolCall, context: TContext) => void | Promise<void>
  /**
   * Reports errors the MCP handler swallows (a factory failure, a rejected
   * request), and anything `onToolCall` throws.
   */
  onError?: (error: Error) => void
} & McpRouteMutations<TContext>

/**
 * `mutations` and `approval` come together, and only with a context that
 * names its user. Leave both out to serve queries only.
 */
type McpRouteMutations<TContext> =
  | { mutations?: undefined; approval?: undefined }
  | (TContext extends McpMutationContext
      ? {
          /**
           * The mutations to serve: `defineMutation` or `defineFormMutation`
           * object-form exports, each with a `describeChange`. Each becomes a
           * tool that only proposes its change, and one app-only
           * `apply_change` tool applies a proposal once the user confirms it
           * in an MCP Apps card. Needs a context with `claims.sub`.
           */
          mutations: readonly AgentMutation<TContext>[]
          /**
           * The settings of the approval step, which `mutations` needs.
           * `undefined` serves queries only: it never turns approval off.
           */
          approval: McpApproval<TContext> | undefined
        }
      : never)

// Matched by name, not class: the app's `@zeno-lib/db` may be another copy.
const isUnauthenticated = (error: unknown) =>
  error instanceof Error && error.name === "UnauthenticatedError"

/**
 * Builds the route handlers of a stateless MCP endpoint that serves `queries`
 * as the bearer token's user:
 *
 * ```ts
 * // app/mcp/route.ts
 * export const { GET, POST, DELETE } = createMcpRoute({ … })
 * ```
 *
 * Each request resolves the caller first, so every MCP request needs a token,
 * then gets a fresh `McpServer` with one tool per definition, served by the MCP
 * SDK's `createMcpHandler`. It answers both the 2026-07-28 revision and the
 * 2025-era `initialize` handshake clients fall back to. A tool runs
 * `definition.invoke(input, context)` and answers what the query returned, as
 * `structuredContent` and as JSON text. An `outputSchema` is listed with the
 * tool: only the keys it names are answered, and an output it refuses fails
 * with an `OutputValidationError`. A thrown error becomes a tool error whose
 * message the model reads. `onToolCall` sees each call to these tools, its
 * outcome and its duration.
 *
 * With `mutations`, each mutation is served as a tool that writes nothing: it
 * runs `definition.describe` and returns the change for an MCP Apps card, with
 * a proposal sealed for this user. The card's Confirm calls the app-only
 * `apply_change`, which checks the seal, the expiry and the user, marks the
 * proposal used, refuses a record that changed since (returning the new
 * change), then runs `definition.invoke`. The host hides `apply_change` from
 * the model, but a plain MCP client lists it: every check is the server's,
 * and the mutations go only to a caller `approval.enabled` returns `true` for.
 * With `approval: undefined`, the route serves queries only, and still checks
 * the mutations when it is built.
 *
 * Throws when the route is built, on an entry that isn't an object-form
 * export, two definitions that share a name, a mutation in `queries`, or a
 * schema that doesn't implement Standard JSON Schema or has a part it can't
 * express, such as a `Date`. With `mutations`, it also throws on a query among
 * them, a mutation without `describeChange`, a tool named `apply_change`, an
 * `approval.secret` shorter than 32 characters, an `approval.ttlSeconds` that
 * isn't a positive number, or an `approval.enabled` that isn't a function.
 */
export function createMcpRoute<TContext>(options: McpRouteOptions<TContext>): {
  DELETE: McpRouteHandler
  GET: McpRouteHandler
  POST: McpRouteHandler
} {
  const {
    getContext,
    instructions,
    name,
    onError,
    onToolCall,
    queries,
    resourceMetadataUrl,
    setup,
    version,
  } = options
  checkAgentDefinitions(queries, { readOnly: true })
  const preparedMutations =
    options.mutations &&
    prepareMutations(queries, options.mutations, options.approval)
  // Once per route, not per request.
  const queryTools = queries.map(({ definition }) => ({
    definition,
    // Its check lets every output through: `parseOutput` checked it already.
    outputSchema: toOutputSchema(definition),
    ...toInputParts(definition),
  }))

  const buildServer = async (context: TContext) => {
    const server = new McpServer(
      { name, version },
      instructions === undefined ? {} : { instructions }
    )
    const reporting = createCallReporting(context, onToolCall, onError)
    const { ended, schema } = reporting
    for (const {
      definition,
      jsonSchema,
      outputSchema,
      validate,
    } of queryTools) {
      const toolName = definition.name
      server.registerTool(
        toolName,
        {
          annotations: { openWorldHint: false, readOnlyHint: true },
          description: definition.description,
          inputSchema: schema(toolName, jsonSchema, validate),
          outputSchema,
        },
        async ({ input, parsed, startedAt }: CheckedInput) => {
          let result: unknown
          let output: unknown
          try {
            result = await definition.invoke(input, context)
            output = await parseOutput(definition, result)
          } catch (error) {
            await ended(toolName, parsed, startedAt, { error, ok: false })
            throw error
          }
          await ended(toolName, parsed, startedAt, { ok: true, result })
          return {
            content: [{ text: JSON.stringify(output), type: "text" as const }],
            structuredContent: output,
          }
        }
      )
    }
    if (preparedMutations && (await preparedMutations.enabled(context))) {
      preparedMutations.register(server, context, reporting)
    }
    await setup?.(server, context)
    return server
  }

  const handle: McpRouteHandler = async (request) => {
    let context: TContext
    try {
      context = await getContext(request)
    } catch (error) {
      if (!isUnauthenticated(error)) {
        throw error
      }
      return bearerAuthChallengeResponse(
        new OAuthError(OAuthErrorCode.InvalidToken, (error as Error).message),
        {
          resourceMetadataUrl:
            typeof resourceMetadataUrl === "function"
              ? resourceMetadataUrl()
              : resourceMetadataUrl,
        }
      )
    }

    // One handler per request: the server closes over this caller's context,
    // and nothing survives between invocations on a serverless host.
    const handler = createMcpHandler(
      () => buildServer(context),
      onError ? { onerror: onError } : {}
    )
    return handler.fetch(request)
  }

  return { DELETE: handle, GET: handle, POST: handle }
}
