import type { ModelMessage, ToolApprovalResponse } from "ai"
import { generateText, validateUIMessages } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, describe, expect, it } from "vitest"
import { z } from "zod"
import type { ToolSchema } from "./agent-tools.ts"
import {
  context,
  getNullablePost,
  getOptionalItems,
  getPost,
  getPublishedOn,
  getViews,
  hiddenPost,
  received,
  renamePost,
  retitlePost,
  stampPost,
  titles,
  undescribedWrite,
} from "./fixtures.test-utils.ts"
import type { AiSdkTools } from "./tools.ts"
import { ToolOutputError, toAiSdkTools } from "./tools.ts"

const usage = {
  inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
  outputTokens: { reasoning: 0, text: 1, total: 1 },
}

/** Calls `toolName` once, then answers in text once the prompt holds a tool message. */
const callTool = (toolName: string, input: unknown) =>
  new MockLanguageModelV4({
    doGenerate: ({ prompt }) =>
      Promise.resolve(
        prompt.some((message) => message.role === "tool")
          ? {
              content: [{ text: "Done.", type: "text" as const }],
              finishReason: { raw: "stop", unified: "stop" as const },
              usage,
              warnings: [],
            }
          : {
              content: [
                {
                  input: JSON.stringify(input),
                  toolCallId: "call-1",
                  toolName,
                  type: "tool-call" as const,
                },
              ],
              finishReason: { raw: "tool_use", unified: "tool-calls" as const },
              usage,
              warnings: [],
            }
      ),
  })

/** The JSON Schema `getNullablePost`'s tool description ends with. */
const toolOutputSchemaIn = (description = ""): unknown => {
  const own = getNullablePost.definition.description
  expect(description.slice(0, own.length)).toBe(own)
  return JSON.parse(description.slice(description.indexOf("{", own.length)))
}

const run = (toolName: string, input: unknown) => {
  const { toolApproval, tools } = toAiSdkTools(
    [getPost, renamePost, hiddenPost],
    context
  )
  return generateText({
    model: callTool(toolName, input),
    prompt: "Go.",
    toolApproval,
    tools,
  })
}

/**
 * Asks for `toolName`, runs `between`, then approves the call and runs the
 * next step, as a chat does across two requests. Throws when the first step
 * asks for no approval. Returns what the model read
 * back about the write: the last prompt's last message.
 */
const approveAndRun = async (
  { toolApproval, tools }: Partial<AiSdkTools> & Pick<AiSdkTools, "tools">,
  toolName: string,
  between: () => void = () => undefined
) => {
  const model = callTool(toolName, { id: "7", title: "Launch" })
  const messages: ModelMessage[] = [{ content: "Go.", role: "user" }]
  const first = await generateText({ messages, model, toolApproval, tools })
  const request = first.content.find(
    (part) => part.type === "tool-approval-request"
  )
  if (!request) {
    throw new Error(`${toolName} ran without asking for approval`)
  }
  const approval: ToolApprovalResponse = {
    approvalId: request.approvalId,
    approved: true,
    type: "tool-approval-response",
  }
  between()
  await generateText({
    messages: [
      ...messages,
      ...first.response.messages,
      { content: [approval], role: "tool" },
    ],
    model,
    toolApproval,
    tools,
  })
  // The package's `lib` predates `Array.prototype.at`.
  const [last] = model.doGenerateCalls.slice(-1)
  const [message] = (last?.prompt ?? []).slice(-1)
  return JSON.stringify(message)
}

beforeEach(() => {
  received.length = 0
  titles.clear()
  titles.set(7, "Draft")
})

describe("toAiSdkTools", () => {
  it("runs a query without approval, parsing its input once", async () => {
    const result = await run("get_post", { id: "7" })

    expect(result.toolResults).toMatchObject([
      { output: { id: 7, title: "Draft" } },
    ])
    expect(received).toEqual([{ id: 7 }])
  })

  it("answers a query with what its outputSchema returns, and fails one it refuses", async () => {
    const { tools } = toAiSdkTools([getNullablePost, getPublishedOn], context)
    const ask = (toolName: string, input: unknown) =>
      generateText({ model: callTool(toolName, input), prompt: "Go.", tools })

    const found = await ask("get_nullable_post", { id: 7 })
    const refused = await ask("get_published_on", {})

    expect(found.toolResults).toMatchObject([
      { output: { id: 7, title: "Draft" } },
    ])
    expect(found.toolResults[0]?.output).not.toHaveProperty("body")
    expect(refused.content).toContainEqual(
      expect.objectContaining({
        error: expect.any(ToolOutputError),
        type: "tool-error",
      })
    )
  })

  it("fails a query whose array or tuple holds an undefined item, which JSON sends as null", async () => {
    const { tools } = toAiSdkTools([getOptionalItems], context)
    const answered = await generateText({
      model: callTool("get_optional_items", {}),
      prompt: "Go.",
      tools,
    })

    expect(answered.content).toContainEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          issues: [
            expect.objectContaining({ path: ["pair", 1] }),
            expect.objectContaining({ path: ["views", 1] }),
          ],
        }),
        type: "tool-error",
      })
    )
  })

  it("shows the model a query's outputSchema in its description, and lets a tool output from an older chat load", async () => {
    const { tools } = toAiSdkTools([getNullablePost], context)
    const model = callTool("get_nullable_post", { id: 7 })
    await generateText({ model, prompt: "Go.", tools })

    const [shown] = model.doGenerateCalls[0]?.tools ?? []
    expect(
      toolOutputSchemaIn(shown?.type === "function" ? shown.description : "")
    ).toMatchObject({
      anyOf: [{ properties: { title: { type: "string" } } }, { type: "null" }],
    })
    // A chat stored before the schema changed still loads.
    const outputSchema = tools.get_nullable_post?.outputSchema as
      | ToolSchema
      | undefined
    expect(await outputSchema?.["~standard"].validate({ id: "7" })).toEqual({
      value: { id: "7" },
    })
  })

  it("answers what the schema returns where the schema would refuse it as input, and the chat loads it back", async () => {
    const { tools } = toAiSdkTools([getViews], context)
    const answered = await generateText({
      model: callTool("get_views", {}),
      prompt: "Go.",
      tools,
    })
    const [result] = answered.toolResults

    expect(result?.output).toEqual({ views: 12 })
    // AI SDK checks a chat's tool outputs again when its messages come back:
    // given the query's own outputSchema, it would refuse the number.
    await expect(
      validateUIMessages({
        messages: [
          {
            id: "reply",
            parts: [
              {
                input: result?.input,
                output: result?.output,
                state: "output-available",
                toolCallId: result?.toolCallId,
                type: "tool-get_views",
              },
            ],
            role: "assistant",
          },
        ],
        tools,
      })
    ).resolves.toMatchObject([{ parts: [{ output: { views: 12 } }] }])
  })

  it("ends the description with the outputSchema as Zod writes it, patterns and formats included", () => {
    const variant = {
      definition: {
        ...getNullablePost.definition,
        outputSchema: z.object({
          id: z.uuid(),
          price: z.number().multipleOf(0.01),
        }),
      },
    }
    const { tools } = toAiSdkTools([variant], context)

    expect(
      toolOutputSchemaIn(String(tools.get_nullable_post?.description))
    ).toMatchObject({
      properties: {
        id: { format: "uuid", pattern: expect.any(String) },
        price: { multipleOf: 0.01 },
      },
    })
  })

  it("holds a write for approval, with the change as the reason", async () => {
    const result = await run("rename_post", { id: "7", title: "Launch" })

    expect(
      result.content.filter((part) => part.type === "tool-approval-request")
    ).toMatchObject([{ reason: 'Post 7\ntitle: "Draft" → "Launch"' }])
    expect(received).toEqual([])
  })

  it("runs an approved write once, from the raw input", async () => {
    await approveAndRun(toAiSdkTools([renamePost], context), "rename_post")

    expect(received).toEqual([{ id: 7, title: "Launch" }])
  })

  it("runs an approved write whose describeChange computes a value on each read", async () => {
    await approveAndRun(toAiSdkTools([stampPost], context), "stamp_post")

    expect(received).toEqual([{ id: 7, title: "Launch" }])
  })

  it("refuses an approved write whose record changed since the approval", async () => {
    const told = await approveAndRun(
      toAiSdkTools([retitlePost], context),
      "retitle_post",
      () => titles.set(7, "Edited elsewhere")
    )

    expect(received).toEqual([])
    expect(titles.get(7)).toBe("Edited elsewhere")
    // The model reads the change as it is now, to ask again.
    expect(told).toContain('title: \\"Edited elsewhere\\" → \\"Launch\\"')
  })

  it("saves no write when the route forgets toolApproval, and tells the model why", async () => {
    const { tools } = toAiSdkTools([renamePost], context)
    const result = await generateText({
      model: callTool("rename_post", { id: "7", title: "Launch" }),
      prompt: "Go.",
      tools,
    })

    expect(received).toEqual([])
    expect(result.content).toContainEqual(
      expect.objectContaining({
        error: expect.objectContaining({
          message: expect.stringContaining("toolApproval"),
        }),
        type: "tool-error",
      })
    )
  })

  it("denies a write whose change can't be read, without asking the user", async () => {
    const result = await run("rename_hidden_post", {})

    expect(
      result.content.filter((part) => part.type === "tool-approval-response")
    ).toMatchObject([
      {
        approved: false,
        reason:
          "Could not read what this change would do: No post 9 for this user",
      },
    ])
    expect(received).toEqual([])
  })

  it("refuses input the schema rejects before asking for approval", async () => {
    const result = await run("rename_post", { id: "7" })

    expect(result.content.map((part) => part.type)).toEqual([
      "tool-call",
      "tool-error",
    ])
  })

  it("refuses a write without describeChange", () => {
    expect(() => toAiSdkTools([undescribedWrite as never], context)).toThrow(
      '"save_post" writes, so it needs a describeChange'
    )
  })

  it("refuses a schema or an outputSchema JSON Schema can't express when the tools are built", () => {
    const since = z.object({ since: z.date() })

    expect(() =>
      toAiSdkTools(
        [{ definition: { ...getPost.definition, schema: since } }],
        context
      )
    ).toThrow("Date cannot be represented in JSON Schema")
    expect(() =>
      toAiSdkTools(
        [
          {
            definition: { ...getNullablePost.definition, outputSchema: since },
          },
        ],
        context
      )
    ).toThrow("Date cannot be represented in JSON Schema")
  })

  it("refuses two tools with one name", () => {
    expect(() => toAiSdkTools([getPost, getPost], context)).toThrow(
      'Two agent tools are named "get_post"'
    )
  })
})
