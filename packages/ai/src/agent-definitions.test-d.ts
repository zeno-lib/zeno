import { createRequestDb } from "@zeno-lib/db/next"
import { streamText } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { expectTypeOf, test } from "vitest"
import { z } from "zod"
import type { AgentMutation, AgentQuery } from "./agent-definitions.ts"
import { toAiSdkTools } from "./ai-sdk.ts"
import {
  context,
  getBearerContext,
  getPostQuery,
  renamePostMutation,
  undescribedMutation,
} from "./fixtures.test-utils.ts"
import { createMcpRoute } from "./mcp.ts"

type Context = typeof context

test("an agent can only use an object-form export, and a mutation only with describeChange", () => {
  const { defineQuery } = createRequestDb({ supabase: () => ({}) as never })
  const positional = defineQuery(z.number(), (_db, input) => input)

  expectTypeOf(getPostQuery).toExtend<AgentQuery<Context>>()
  expectTypeOf(renamePostMutation).toExtend<AgentMutation<Context>>()
  expectTypeOf(undescribedMutation).not.toExtend<AgentMutation<Context>>()
  expectTypeOf(positional).not.toExtend<AgentQuery<Context>>()
})

test("createMcpRoute takes queries, run as the bearer caller", () => {
  createMcpRoute({
    getContext: getBearerContext,
    name: "example",
    queries: [getPostQuery],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
  createMcpRoute({
    getContext: getBearerContext,
    name: "example",
    // @ts-expect-error: a mutation goes in mutations, never in queries
    queries: [renamePostMutation],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
})

test("createMcpRoute takes mutations only with approval and a context that names its user", () => {
  const approval = {
    enabled: () => true,
    markUsed: () => true,
    secret: "x",
  }
  createMcpRoute({
    approval,
    getContext: getBearerContext,
    mutations: [renamePostMutation],
    name: "example",
    queries: [getPostQuery],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
  const secret = process.env.MCP_PROPOSAL_SECRET
  createMcpRoute({
    approval: secret
      ? { enabled: ({ via }) => via === "Claude", markUsed: () => true, secret }
      : undefined,
    getContext: getBearerContext,
    mutations: [renamePostMutation],
    name: "example",
    queries: [getPostQuery],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
  // @ts-expect-error: mutations without approval: a mutation runs only once the user approves it
  createMcpRoute({
    getContext: getBearerContext,
    mutations: [renamePostMutation],
    name: "example",
    queries: [getPostQuery],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
  const { enabled: _, ...withoutEnabled } = approval
  createMcpRoute({
    // @ts-expect-error: approval without enabled: in 0.4.0, leaving it out served the mutations to every client
    approval: withoutEnabled,
    getContext: getBearerContext,
    mutations: [renamePostMutation],
    name: "example",
    queries: [getPostQuery],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  })
  type Anonymous = { via: string }
  const anonymous = {
    approval,
    getContext: () => Promise.resolve<Anonymous>({ via: "Claude" }),
    mutations: [renamePostMutation as unknown as AgentMutation<Anonymous>],
    name: "example",
    queries: [],
    resourceMetadataUrl: "https://app.example.com/.well-known/x",
    version: "1.0.0",
  }
  // @ts-expect-error: a proposal is sealed for claims.sub
  createMcpRoute(anonymous)
})

test("toAiSdkTools plugs into streamText as is", () => {
  const { toolApproval, tools } = toAiSdkTools(
    [getPostQuery, renamePostMutation],
    context
  )
  streamText({
    model: new MockLanguageModelV4(),
    prompt: "Go.",
    toolApproval,
    tools,
  })
})
