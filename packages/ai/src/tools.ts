import type { ModelMessage, Tool, ToolApprovalStatus } from "ai"
import { tool } from "ai"
import type {
  AgentTool,
  AgentWriteDefinition,
  ToolSchema,
} from "./agent-tools.ts"
import {
  approvedFrom,
  checkAgentTools,
  formatChange,
  toToolInputSchema,
  toToolOutputSchema,
} from "./agent-tools.ts"
import { toToolOutput } from "./tool-output.ts"

export { ToolOutputError } from "./tool-output.ts"

/** Asks for the user's approval of one write, with the change as its reason. */
export type ToolApprovalFunction = (
  input: unknown
) => Promise<ToolApprovalStatus>

export type AiSdkTools = {
  /** One AI SDK tool per definition, keyed by its name. */
  // biome-ignore lint/suspicious/noExplicitAny: AI SDK's own `ToolSet` is keyed to `Tool<any, any>`.
  tools: Record<string, Tool<any, unknown>>
  /**
   * `streamText`'s `toolApproval`: one entry per write. Merge your own tools'
   * entries into it rather than replacing it.
   */
  toolApproval: Record<string, ToolApprovalFunction>
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

// The change the user approved for `toolCallId`: the reason of its approval
// request, which the chat sends back with the messages. `undefined` when the
// approval showed no change (the route forgot `toolApproval`).
const approvedChange = (messages: ModelMessage[], toolCallId: string) => {
  let reason: string | undefined
  for (const message of messages) {
    if (message.role !== "assistant" || typeof message.content === "string") {
      continue
    }
    for (const part of message.content) {
      if (
        part.type === "tool-approval-request" &&
        part.toolCallId === toolCallId
      ) {
        ;({ reason } = part)
      }
    }
  }
  return reason
}

// Throws unless `describe` still returns the change the user approved.
const checkApproved = async <TContext>(
  definition: AgentWriteDefinition<TContext>,
  input: unknown,
  context: TContext,
  approved: string | undefined
) => {
  if (approved === undefined) {
    throw new Error(
      "Not saved: this write was approved without its change. Pass toolApproval to streamText."
    )
  }
  const change = await definition.describe(input, context)
  if (!change) {
    throw new Error("Not saved: this change can't be described")
  }
  if (!approvedFrom(approved, change)) {
    throw new Error(
      `Not saved: the record changed since the user approved this. The change is now:\n${formatChange(change)}\nAsk the user to approve it again.`
    )
  }
}

// The sentence that ends a query's tool description with its output schema, as
// Zod writes it, since AI SDK has no other way to show it to a model.
const describeToolOutput = (outputSchema: ToolSchema) => {
  const { $schema: _dialect, ...jsonSchema } = outputSchema[
    "~standard"
  ].jsonSchema.output({ target: "draft-2020-12" })
  return `It answers JSON that matches this schema: ${JSON.stringify(jsonSchema)}`
}

/**
 * Turns a tool list into AI SDK tools that run as `context`'s caller, plus the
 * `toolApproval` for `streamText`. Build both per request, from the request's
 * context (`withVia(await getRequestContext(), "AI assistant")`).
 *
 * - A tool runs `definition.invoke(input, context)`. A form action's
 *   `{ ok: false }` comes back as the tool's output; a thrown error becomes AI
 *   SDK's tool error, whose message the model reads.
 * - Every write waits for the user: its approval's reason is the change from
 *   `definition.describe`, formatted by `formatChange`. When `describe` throws
 *   (the record is not visible to the caller, say), the call is denied with
 *   the error as its reason, never put to the user without the change.
 * - An approved write runs only while `describe` still starts from the change
 *   the user approved (the same fields, each with the same old value), read
 *   back from the approval request in the messages. When the record changed in
 *   between, the write is refused with the change now, and the model can ask
 *   again. The check and the write are not one transaction.
 * - A write with no approval request in the messages is refused, so a route
 *   that forgets `toolApproval` saves nothing and its model reads why.
 * - The output is JSON: a `bigint` becomes its decimal string. A query with an
 *   `outputSchema` fails with a `ToolOutputError` when the schema refuses its
 *   output, and its description ends with the schema, which AI SDK doesn't
 *   show a model.
 *
 * Throws when two tools share a name, a write has no `describeChange`, or a
 * schema doesn't implement Standard JSON Schema or has a part it can't
 * express, such as a `Date`.
 */
export function toAiSdkTools<TContext>(
  agentTools: readonly AgentTool<TContext>[],
  context: TContext
): AiSdkTools {
  checkAgentTools(agentTools)

  const tools: AiSdkTools["tools"] = {}
  const toolApproval: AiSdkTools["toolApproval"] = {}

  for (const { definition } of agentTools) {
    const outputSchema = toToolOutputSchema(definition)
    tools[definition.name] = tool({
      description: definition.outputSchema
        ? `${definition.description}\n\n${describeToolOutput(definition.outputSchema)}`
        : definition.description,
      execute: async (input: unknown, { messages, toolCallId }) => {
        if (!definition.readOnly) {
          await checkApproved(
            definition,
            input,
            context,
            approvedChange(messages, toolCallId)
          )
        }
        const result = await definition.invoke(input, context)
        return (await toToolOutput(definition, result)).value
      },
      inputSchema: toToolInputSchema(definition),
      ...(outputSchema ? { outputSchema } : {}),
    })

    if (!definition.readOnly) {
      toolApproval[definition.name] = async (input) => {
        try {
          const change = await definition.describe(input, context)
          if (!change) {
            return { reason: "This change can't be described", type: "denied" }
          }
          return { reason: formatChange(change), type: "user-approval" }
        } catch (error) {
          return {
            reason: `Could not read what this change would do: ${errorMessage(error)}`,
            type: "denied",
          }
        }
      }
    }
  }

  return { toolApproval, tools }
}
