import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"
import { SessionRevokedError } from "@zeno-lib/db/next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import type { AgentMutation } from "./agent-definitions.ts"
import { CARD_URI, PROPOSAL_META_KEY } from "./approval-protocol.ts"
import {
  getBearerContext,
  getCheckedPostQuery,
  getHiddenPostQuery,
  getNullablePostQuery,
  getPostQuery,
  getPropertyQuery,
  getPublishedOnQuery,
  getViewsQuery,
  listPostsQuery,
  received,
  renamePostMutation,
  retitlePostMutation,
  titles,
} from "./fixtures.test-utils.ts"
import type { McpApproval, McpToolCall, UsedProposal } from "./mcp.ts"
import {
  createMcpRoute,
  InputValidationError,
  OutputValidationError,
  ProposalRefusedError,
} from "./mcp.ts"

const METADATA_URL =
  "https://app.example.com/.well-known/oauth-protected-resource/mcp"

const route = createMcpRoute({
  getContext: getBearerContext,
  name: "example",
  queries: [getPostQuery, listPostsQuery],
  resourceMetadataUrl: () => METADATA_URL,
  version: "1.0.0",
})

// Sends the client's requests straight to the route handlers, with a token.
const routeFetch =
  (token: string, target: typeof route) =>
  (url: string | URL, init?: RequestInit) => {
    const request = new Request(url, init)
    request.headers.set("authorization", `Bearer ${token}`)
    const method = request.method as "DELETE" | "GET" | "POST"
    return target[method](request)
  }

const clients: Client[] = []

const connect = async (
  mode: "legacy" | { pin: string },
  target: typeof route = route,
  token = "good"
) => {
  const client = new Client(
    { name: "test", version: "1.0.0" },
    { versionNegotiation: { mode } }
  )
  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://app.example.com/mcp"), {
      fetch: routeFetch(token, target),
    })
  )
  return client
}

beforeEach(() => {
  received.length = 0
})

afterEach(async () => {
  await Promise.all(clients.map((client) => client.close()))
  clients.length = 0
})

describe("createMcpRoute", () => {
  it.each([
    ["2026-07-28", { pin: "2026-07-28" }, "2026-07-28"],
    ["the 2025 initialize fallback", "legacy", "2025-11-25"],
  ] as const)("serves the tools over %s", async (_, mode, revision) => {
    const connected = await connect(mode)
    expect(connected.getNegotiatedProtocolVersion()).toBe(revision)

    const { tools } = await connected.listTools()
    const result = await connected.callTool({
      arguments: { id: "7" },
      name: "get_post",
    })

    expect(tools).toMatchObject([
      {
        annotations: { openWorldHint: false, readOnlyHint: true },
        inputSchema: { properties: { id: { type: "string" } } },
        name: "get_post",
      },
      { name: "list_posts" },
    ])
    expect(result.content).toEqual([
      { text: '{"id":7,"title":"Draft"}', type: "text" },
    ])
    // A query without an outputSchema still answers structured content.
    expect(result.structuredContent).toEqual({ id: 7, title: "Draft" })
    expect(received).toEqual([{ id: 7 }])
  })

  it("lists a paged query's limit and offset, and checks them before it runs", async () => {
    const connected = await connect({ pin: "2026-07-28" })
    const { tools } = await connected.listTools()

    expect(tools.find(({ name }) => name === "list_posts")).toMatchObject({
      inputSchema: {
        properties: {
          limit: { type: "integer" },
          offset: { type: "integer" },
          status: { enum: ["draft", "published"] },
        },
      },
    })
    await expect(
      connected.callTool({ arguments: { limit: 1000 }, name: "list_posts" })
    ).resolves.toMatchObject({ isError: true })
    await connected.callTool({
      arguments: { status: "draft" },
      name: "list_posts",
    })
    expect(received).toMatchObject([{ offset: 0, status: "draft" }])
  })

  describe("outputSchema", () => {
    const calls: McpToolCall[] = []
    const outputSchemaRoute = createMcpRoute({
      getContext: getBearerContext,
      name: "example",
      onToolCall: (call) => {
        calls.push(call)
      },
      queries: [getNullablePostQuery, getPublishedOnQuery, getViewsQuery],
      resourceMetadataUrl: METADATA_URL,
      version: "1.0.0",
    })

    beforeEach(() => {
      calls.length = 0
    })

    it("answers only the keys the schema lists, while onToolCall gets the whole result", async () => {
      const connected = await connect({ pin: "2026-07-28" }, outputSchemaRoute)

      const { tools } = await connected.listTools()
      const found = await connected.callTool({
        arguments: { id: 7 },
        name: "get_nullable_post",
      })

      expect(tools[0]?.outputSchema).toMatchObject({
        anyOf: [
          { properties: { id: {}, title: {} }, type: "object" },
          { type: "null" },
        ],
      })
      // `body` is not in the schema, so it never reaches the model.
      expect(found.structuredContent).toEqual({ id: 7, title: "Draft" })
      expect(found.content).toEqual([
        { text: '{"id":7,"title":"Draft"}', type: "text" },
      ])
      // onToolCall still sees what the query returned.
      expect(calls[0]).toMatchObject({
        ok: true,
        result: { body: "Long text" },
      })
    })

    it.each([
      ["2026-07-28", { pin: "2026-07-28" }, null],
      // The 2025 revision takes only an object: the SDK wraps the tool output.
      ["the 2025 initialize fallback", "legacy", { result: null }],
    ] as const)(
      "answers null for a record the user can't see, over %s",
      async (_, mode, structuredContent) => {
        const connected = await connect(mode, outputSchemaRoute)

        const result = await connected.callTool({
          arguments: { id: 9 },
          name: "get_nullable_post",
        })

        expect(result.isError).toBeFalsy()
        expect(result.structuredContent).toEqual(structuredContent)
        expect(result.content).toEqual([{ text: "null", type: "text" }])
      }
    )

    it("fails a call whose output the schema refuses, and reports why", async () => {
      const connected = await connect({ pin: "2026-07-28" }, outputSchemaRoute)

      const result = await connected.callTool({
        arguments: {},
        name: "get_published_on",
      })

      expect(result).toMatchObject({
        content: [{ text: expect.stringContaining("publishedOn: ") }],
        isError: true,
      })
      expect(result.structuredContent).toBeUndefined()
      const [call] = calls
      expect(call?.ok === false && call.error).toBeInstanceOf(
        OutputValidationError
      )
      expect(call?.ok === false && call.error).toMatchObject({
        issues: [expect.objectContaining({ path: ["publishedOn"] })],
      })
    })

    it("checks an output once, so a schema may turn text into a number", async () => {
      const connected = await connect({ pin: "2026-07-28" }, outputSchemaRoute)

      const result = await connected.callTool({
        arguments: {},
        name: "get_views",
      })

      // Given the query's own outputSchema, the MCP SDK would refuse the number
      // its pipe returns.
      expect(result.isError).toBeFalsy()
      expect(result.structuredContent).toEqual({ views: 12 })
    })

    // A route whose one query has `outputSchema`.
    const routeWith = (outputSchema: z.ZodType) =>
      createMcpRoute({
        getContext: getBearerContext,
        name: "example",
        queries: [
          {
            definition: {
              ...getNullablePostQuery.definition,
              outputSchema,
            },
          },
        ],
        resourceMetadataUrl: METADATA_URL,
        version: "1.0.0",
      })

    it("lists an outputSchema with an id as an object, not a $ref", async () => {
      const postSchema = z
        .object({ id: z.number(), title: z.string() })
        .meta({ id: "Post" })
      const connected = await connect(
        { pin: "2026-07-28" },
        routeWith(postSchema)
      )

      const { tools } = await connected.listTools()
      const result = await connected.callTool({
        arguments: { id: 7 },
        name: "get_nullable_post",
      })

      expect(tools[0]?.outputSchema).toMatchObject({
        properties: { id: { type: "number" }, title: { type: "string" } },
        type: "object",
      })
      expect(tools[0]?.outputSchema).not.toHaveProperty("$ref")
      expect(result.structuredContent).toEqual({ id: 7, title: "Draft" })
    })

    it.each([
      ["2026-07-28", { pin: "2026-07-28" }],
      ["the 2025 initialize fallback", "legacy"],
    ] as const)(
      "answers a client that listed the tools before a deploy added a key to the outputSchema, over %s",
      async (_, mode) => {
        const postSchema = z.object({ id: z.number(), title: z.string() })
        let live = routeWith(postSchema)
        const connected = await connect(mode, {
          DELETE: (request) => live.DELETE(request),
          GET: (request) => live.GET(request),
          POST: (request) => live.POST(request),
        })
        await connected.listTools()

        // The client checks each output against the list it fetched.
        live = routeWith(postSchema.extend({ body: z.string() }))
        const result = await connected.callTool({
          arguments: { id: 7 },
          name: "get_nullable_post",
        })

        expect(result.isError).toBeFalsy()
        expect(result.structuredContent).toEqual({
          body: "Long text",
          id: 7,
          title: "Draft",
        })
      }
    )

    it("lists a query's fields, and answers only the ones asked for", async () => {
      const fieldsRoute = createMcpRoute({
        getContext: getBearerContext,
        name: "example",
        queries: [getPropertyQuery],
        resourceMetadataUrl: METADATA_URL,
        version: "1.0.0",
      })
      const connected = await connect({ pin: "2026-07-28" }, fieldsRoute)

      const [tool] = (await connected.listTools()).tools
      const asked = await connected.callTool({
        arguments: { fields: ["debts.lender"], id: 7 },
        name: "get_property",
      })

      expect(tool?.inputSchema.properties).toHaveProperty("fields")
      expect(tool?.outputSchema).toMatchObject({
        properties: { debts: { required: ["hasMore", "items", "total"] } },
        required: ["id"],
        type: "object",
      })
      expect(asked.structuredContent).toEqual({
        debts: { hasMore: true, items: [{ id: 1, lender: "UBS" }], total: 2 },
        id: 7,
      })
    })
  })

  it("answers a request without a valid token with a 401 that points at the metadata", async () => {
    const response = await route.POST(
      new Request("https://app.example.com/mcp", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: {
          authorization: "Bearer expired",
          "content-type": "application/json",
        },
        method: "POST",
      })
    )

    expect(response.status).toBe(401)
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${METADATA_URL}"`
    )
  })

  it("answers a revoked session with a 401 too", async () => {
    // A context that queries throws this for a banned user's valid token.
    const revokedRoute = createMcpRoute({
      getContext: () => Promise.reject(new SessionRevokedError("user_banned")),
      name: "example",
      queries: [getPostQuery],
      resourceMetadataUrl: METADATA_URL,
      version: "1.0.0",
    })

    const response = await revokedRoute.POST(
      new Request("https://app.example.com/mcp", {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: {
          authorization: "Bearer good",
          "content-type": "application/json",
        },
        method: "POST",
      })
    )

    expect(response.status).toBe(401)
  })

  it("refuses a mutation among the queries", () => {
    expect(() =>
      createMcpRoute({
        getContext: getBearerContext,
        name: "example",
        queries: [renamePostMutation as never],
        resourceMetadataUrl: METADATA_URL,
        version: "1.0.0",
      })
    ).toThrow('"rename_post" is a mutation, and only queries are served here')
  })

  it("refuses an outputSchema JSON Schema can't express when the route is built", () => {
    expect(() =>
      createMcpRoute({
        getContext: getBearerContext,
        name: "example",
        queries: [
          {
            definition: {
              ...getPostQuery.definition,
              outputSchema: z.object({ since: z.date() }),
            },
          },
        ],
        resourceMetadataUrl: METADATA_URL,
        version: "1.0.0",
      })
    ).toThrow("Date cannot be represented in JSON Schema")
  })

  describe("onToolCall", () => {
    const calls: [McpToolCall, unknown][] = []
    const errors: Error[] = []

    const auditedRoute = (
      onToolCall: Parameters<typeof createMcpRoute>[0]["onToolCall"] = (
        call,
        context
      ) => {
        calls.push([call, context])
      }
    ) =>
      createMcpRoute({
        getContext: getBearerContext,
        name: "example",
        onError: (error) => errors.push(error),
        onToolCall,
        queries: [
          getPostQuery,
          getHiddenPostQuery,
          getCheckedPostQuery,
          listPostsQuery,
        ],
        resourceMetadataUrl: METADATA_URL,
        version: "1.0.0",
      })

    beforeEach(() => {
      calls.length = 0
      errors.length = 0
    })

    it("reports a success with the parsed input, the result and the caller", async () => {
      const connected = await connect({ pin: "2026-07-28" }, auditedRoute())

      await connected.callTool({ arguments: { id: "7" }, name: "get_post" })

      expect(calls).toEqual([
        [
          {
            durationMs: expect.any(Number),
            input: { id: 7 },
            name: "get_post",
            ok: true,
            result: { id: 7, title: "Draft" },
          },
          expect.objectContaining({
            claims: expect.objectContaining({ sub: "user-1" }),
            via: "Claude",
          }),
        ],
      ])
    })

    it("reports a tool that throws, and the client still gets its error", async () => {
      const connected = await connect({ pin: "2026-07-28" }, auditedRoute())

      const result = await connected.callTool({
        arguments: {},
        name: "get_hidden_post",
      })

      expect(result).toMatchObject({
        content: [{ text: "No post 9 for this user" }],
        isError: true,
      })
      expect(calls).toHaveLength(1)
      expect(calls[0]?.[0]).toMatchObject({
        error: new Error("No post 9 for this user"),
        input: {},
        name: "get_hidden_post",
        ok: false,
      })
    })

    it("reports input the schema refuses, with the raw arguments, before the tool runs", async () => {
      const connected = await connect({ pin: "2026-07-28" }, auditedRoute())

      const result = await connected.callTool({
        arguments: { limit: 1000 },
        name: "list_posts",
      })

      expect(result).toMatchObject({ isError: true })
      expect(received).toEqual([])
      expect(calls).toHaveLength(1)
      const [call] = calls[0] ?? []
      expect(call).toMatchObject({
        input: { limit: 1000 },
        name: "list_posts",
        ok: false,
      })
      expect(call?.ok === false && call.error).toBeInstanceOf(
        InputValidationError
      )
      expect(call?.ok === false && call.error).toMatchObject({
        issues: [expect.objectContaining({ path: ["limit"] })],
        message: expect.stringContaining("limit: "),
      })
    })

    it("reports a schema that throws, before the tool runs", async () => {
      const connected = await connect({ pin: "2026-07-28" }, auditedRoute())

      const result = await connected.callTool({
        arguments: {},
        name: "get_checked_post",
      })

      expect(result).toMatchObject({ isError: true })
      expect(received).toEqual([])
      expect(calls.map(([call]) => call)).toMatchObject([
        {
          error: new Error("Lookup unavailable"),
          input: {},
          name: "get_checked_post",
          ok: false,
        },
      ])
    })

    it.each([
      ["2026-07-28", { pin: "2026-07-28" }],
      ["the 2025 initialize fallback", "legacy"],
    ] as const)(
      "leaves the output unchanged when it throws, over %s, and passes the error to onError",
      async (_, mode) => {
        const failure = new Error("audit log unreachable")
        const connected = await connect(
          mode,
          auditedRoute(() => Promise.reject(failure))
        )

        const result = await connected.callTool({
          arguments: { id: "7" },
          name: "get_post",
        })

        expect(result.isError).toBeFalsy()
        expect(result.content).toEqual([
          { text: '{"id":7,"title":"Draft"}', type: "text" },
        ])
        expect(errors).toEqual([failure])
      }
    )
  })
})

describe("createMcpRoute mutations", () => {
  const SECRET = "a-test-secret-that-is-long-enough-to-sign"
  const used = new Set<string>()
  const marked: UsedProposal[] = []
  const calls: McpToolCall[] = []

  type Context = Awaited<ReturnType<typeof getBearerContext>>

  const mutationRoute = (
    approval: Partial<McpApproval<Context>> = {},
    mutations: readonly AgentMutation<Context>[] = [retitlePostMutation]
  ) =>
    createMcpRoute({
      approval: {
        enabled: () => true,
        markUsed: (proposal) => {
          marked.push(proposal)
          if (used.has(proposal.id)) {
            return false
          }
          used.add(proposal.id)
          return true
        },
        secret: SECRET,
        ...approval,
      },
      getContext: getBearerContext,
      mutations,
      name: "example",
      onToolCall: (call) => {
        calls.push(call)
      },
      queries: [getPostQuery],
      resourceMetadataUrl: METADATA_URL,
      version: "1.0.0",
    })

  // What an app builds where its secret isn't set.
  const routeWithoutApproval = (
    mutations: readonly AgentMutation<Context>[] = [retitlePostMutation]
  ) =>
    createMcpRoute({
      approval: undefined,
      getContext: getBearerContext,
      mutations,
      name: "example",
      queries: [getPostQuery],
      resourceMetadataUrl: METADATA_URL,
      version: "1.0.0",
    })

  type Result = Awaited<ReturnType<Client["callTool"]>>

  const proposalOf = (result: Result) =>
    (result._meta as Record<string, unknown> | undefined)?.[
      PROPOSAL_META_KEY
    ] as string

  const propose = async (connected: Client, title = "Launch") => {
    const result = await connected.callTool({
      arguments: { id: "7", title },
      name: "retitle_post",
    })
    return { proposal: proposalOf(result), result }
  }

  const apply = (connected: Client, proposal: string) =>
    connected.callTool({ arguments: { proposal }, name: "apply_change" })

  beforeEach(() => {
    titles.clear()
    titles.set(7, "Draft")
    used.clear()
    marked.length = 0
    calls.length = 0
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ["2026-07-28", { pin: "2026-07-28" }],
    ["the 2025 initialize fallback", "legacy"],
  ] as const)(
    "proposes the change for the card and writes nothing, over %s",
    async (_, mode) => {
      const connected = await connect(mode, mutationRoute())

      const { tools } = await connected.listTools()
      const { proposal, result } = await propose(connected)
      const card = await connected.readResource({ uri: CARD_URI })

      expect(tools).toMatchObject([
        { name: "get_post" },
        {
          _meta: { ui: { resourceUri: CARD_URI } },
          annotations: { readOnlyHint: true },
          name: "retitle_post",
        },
        {
          _meta: { ui: { resourceUri: CARD_URI, visibility: ["app"] } },
          name: "apply_change",
        },
      ])
      expect(result.isError).toBeFalsy()
      expect(result.structuredContent).toEqual({
        change: {
          changes: [{ field: "title", from: "Draft", to: "Launch" }],
          entity: "Post 7",
        },
        status: "proposed",
      })
      expect(proposal).toEqual(expect.any(String))
      expect(result.content).toEqual([
        {
          text: expect.stringContaining("Nothing is saved until they confirm"),
          type: "text",
        },
      ])
      expect(card.contents).toMatchObject([
        {
          mimeType: "text/html;profile=mcp-app",
          text: expect.stringContaining('<script type="module">'),
          uri: CARD_URI,
        },
      ])
      expect(received).toEqual([])
      expect(titles.get(7)).toBe("Draft")
    }
  )

  it("applies an approved proposal once, and refuses it again", async () => {
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(connected)

    const applied = await apply(connected, proposal)
    const replayed = await apply(connected, proposal)

    expect(applied.isError).toBeFalsy()
    expect(applied.structuredContent).toMatchObject({ status: "applied" })
    expect(replayed).toMatchObject({
      isError: true,
      structuredContent: { status: "used" },
    })
    expect(received).toEqual([{ id: 7, title: "Launch" }])
    expect(titles.get(7)).toBe("Launch")
    expect(marked).toEqual([
      expect.objectContaining({ tool: "retitle_post", user: "user-1" }),
      expect.objectContaining({ id: marked[0]?.id }),
    ])
  })

  it("reports the propose and apply calls to onToolCall", async () => {
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(connected)
    await apply(connected, proposal)
    await apply(connected, proposal)

    const proposalId = marked[0]?.id
    expect(calls).toMatchObject([
      {
        input: { id: 7, title: "Launch" },
        name: "retitle_post",
        ok: true,
        result: { change: { entity: "Post 7" }, proposalId },
      },
      {
        input: {
          input: { id: "7", title: "Launch" },
          proposalId,
          tool: "retitle_post",
        },
        name: "apply_change",
        ok: true,
        result: { retitled: 7 },
      },
      { name: "apply_change", ok: false },
    ])
    const [, , refused] = calls
    expect(refused?.ok === false && refused.error).toBeInstanceOf(
      ProposalRefusedError
    )
    expect(refused?.ok === false && refused.error).toMatchObject({
      reason: "used",
    })
  })

  // Swaps the sealed payload's title, keeping the signature.
  const tamper = (proposal: string) => {
    const [version, payload, signature] = proposal.split(".")
    const decoded = JSON.parse(
      Buffer.from(payload ?? "", "base64url").toString()
    )
    decoded.input.title = "Hijacked"
    const forged = Buffer.from(JSON.stringify(decoded)).toString("base64url")
    return `${version}.${forged}.${signature}`
  }

  it.each([
    ["an edited proposal", tamper],
    ["a made-up proposal", () => "zp1.e30.AAAA"],
    // A base64url length `atob` throws on.
    ["an undecodable signature", () => "zp1.e30.A"],
    ["not a proposal", () => "anything"],
  ])("refuses %s as invalid", async (_, forge) => {
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(connected)

    const result = await apply(connected, forge(proposal))

    expect(result).toMatchObject({
      isError: true,
      structuredContent: { status: "invalid" },
    })
    expect(received).toEqual([])
    expect(marked).toEqual([])
  })

  it("refuses a proposal another server's secret sealed", async () => {
    const other = await connect(
      { pin: "2026-07-28" },
      mutationRoute({ secret: "another-secret-that-is-also-long-enough" })
    )
    const { proposal } = await propose(other)
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())

    await expect(apply(connected, proposal)).resolves.toMatchObject({
      structuredContent: { status: "invalid" },
    })
    expect(received).toEqual([])
  })

  it("verifies with a rotated-out secret while it is still listed", async () => {
    const old = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(old)
    const connected = await connect(
      { pin: "2026-07-28" },
      mutationRoute({
        secret: ["a-new-secret-that-is-long-enough-to-sign", SECRET],
      })
    )

    await expect(apply(connected, proposal)).resolves.toMatchObject({
      structuredContent: { status: "applied" },
    })
  })

  it("refuses an expired proposal", async () => {
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(connected)
    const now = Date.now()
    vi.spyOn(Date, "now").mockReturnValue(now + 600_001)

    const result = await apply(connected, proposal)

    expect(result).toMatchObject({
      isError: true,
      structuredContent: { status: "expired" },
    })
    expect(received).toEqual([])
    expect(marked).toEqual([])
  })

  it("refuses another user's proposal", async () => {
    const target = mutationRoute()
    const mine = await connect({ pin: "2026-07-28" }, target)
    const { proposal } = await propose(mine)
    const theirs = await connect({ pin: "2026-07-28" }, target, "other")

    const result = await apply(theirs, proposal)

    expect(result).toMatchObject({
      isError: true,
      structuredContent: { status: "wrong-user" },
    })
    expect(received).toEqual([])
    expect(marked).toEqual([])
  })

  it("refuses a stale proposal with the new change, which the user can approve", async () => {
    const connected = await connect({ pin: "2026-07-28" }, mutationRoute())
    const { proposal } = await propose(connected)
    titles.set(7, "Edited elsewhere")

    const stale = await apply(connected, proposal)

    expect(stale).toMatchObject({
      isError: true,
      structuredContent: {
        change: {
          changes: [{ field: "title", from: "Edited elsewhere", to: "Launch" }],
        },
        status: "stale",
      },
    })
    expect(received).toEqual([])

    const fresh = proposalOf(stale)
    expect(fresh).not.toBe(proposal)
    await expect(apply(connected, fresh)).resolves.toMatchObject({
      structuredContent: { status: "applied" },
    })
    expect(titles.get(7)).toBe("Launch")
  })

  it.each([
    ["without mutations", route],
    ["when approval is undefined", routeWithoutApproval()],
    ["when enabled returns false", mutationRoute({ enabled: () => false })],
  ])("serves queries alone %s", async (_, target) => {
    const connected = await connect({ pin: "2026-07-28" }, target)

    const { tools } = await connected.listTools()

    expect(tools.map(({ name }) => name)).toContain("get_post")
    expect(tools.map(({ name }) => name)).not.toContain("apply_change")
    expect(tools.map(({ name }) => name)).not.toContain("retitle_post")
    expect(connected.getServerCapabilities()?.resources).toBeUndefined()
  })

  it.each([
    [
      "a secret shorter than 32 characters",
      () => mutationRoute({ secret: "too-short" }),
      "approval.secret must be at least 32 characters",
    ],
    [
      "a query among the mutations",
      () => mutationRoute({}, [getPostQuery as never]),
      '"get_post" is a query: serve it in queries',
    ],
    [
      "an approval with no enabled, as 0.4.0 allowed",
      () => mutationRoute({ enabled: undefined }),
      "approval.enabled must be a function",
    ],
    [
      "two mutations with one name, even when approval is undefined",
      () => routeWithoutApproval([retitlePostMutation, retitlePostMutation]),
      'Two agent definitions are named "retitle_post"',
    ],
  ])("refuses %s", (_, build, message) => {
    expect(build).toThrow(message)
  })
})
