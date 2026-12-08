import type { ModelMessage, Tool, ToolApprovalStatus } from "ai"
import { tool } from "ai"
import type {
  AgentDefinition,
  AgentMutation,
  AgentMutationDefinition,
  AgentQuery,
} from "./agent-definitions.ts"
import {
  approvedFrom,
  checkAgentDefinitions,
  formatChange,
  toInputSchema,
} from "./agent-definitions.ts"
import { parseOutput } from "./parse-output.ts"

export { OutputValidationError } from "./parse-output.ts"

/**
 * Asks for the user's approval of one mutation, with the change as its reason.
 */
export type ToolApprovalFunction = (
  input: unknown
) => Promise<ToolApprovalStatus>

export type AiSdkTools = {
  /** One AI SDK tool per definition, keyed by its name. */
  // biome-ignore lint/suspicious/noExplicitAny: AI SDK's own `ToolSet` is keyed to `Tool<any, any>`.
  tools: Record<string, Tool<any, unknown>>
  /**
   * `streamText`'s `toolApproval`: one entry per mutation. Merge your own
   * tools' entries into it rather than replacing it.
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
  definition: AgentMutationDefinition<TContext>,
  input: unknown,
  context: TContext,
  approved: string | undefined
) => {
  if (approved === undefined) {
    throw new Error(
      "Not saved: this mutation was approved without its change. Pass toolApproval to streamText."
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

// A tool's description: the definition's own, then its output schema, since AI
// SDK has no other way to show it to a model.
const toDescription = ({
  description,
  outputSchema,
}: Pick<AgentDefinition<never>, "description" | "outputSchema">) => {
  if (!outputSchema) {
    return description
  }
  const { $schema: _dialect, ...jsonSchema } = outputSchema[
    "~standard"
  ].jsonSchema.output({ target: "draft-2020-12" })
  return `${description}\n\nIt answers JSON that matches this schema: ${JSON.stringify(jsonSchema)}`
}

/**
 * Turns the queries and mutations an agent may use into AI SDK tools that run
 * as `context`'s caller, plus the `toolApproval` for `streamText`. Build both
 * per request, from the request's context
 * (`withVia(await getRequestContext(), "AI assistant")`).
 *
 * - A tool runs `definition.invoke(input, context)`. A form mutation's
 *   `{ ok: false }` comes back as the tool's output; a thrown error becomes AI
 *   SDK's tool error, whose message the model reads.
 * - Every mutation waits for the user: its approval's reason is the change from
 *   `definition.describe`, formatted by `formatChange`. When `describe` throws
 *   (the record is not visible to the caller, say), the call is denied with
 *   the error as its reason, never put to the user without the change.
 * - An approved mutation runs only while `describe` still starts from the
 *   change the user approved (the same fields, each with the same old value),
 *   read back from the approval request in the messages. When the record
 *   changed in between, the mutation is refused with the change now, and the
 *   model can ask again. The check and the write are not one transaction.
 * - A mutation with no approval request in the messages is refused, so a route
 *   that forgets `toolApproval` saves nothing and its model reads why.
 * - The output is JSON: a `bigint` becomes its decimal string. A query with an
 *   `outputSchema` fails with an `OutputValidationError` when the schema
 *   refuses its output, and its description ends with the schema, which AI SDK
 *   doesn't show a model.
 *
 * Throws when two definitions share a name, a mutation has no
 * `describeChange`, or a schema doesn't implement Standard JSON Schema or has a
 * part it can't express, such as a `Date`.
 */
export function toAiSdkTools<TContext>(
  queriesAndMutations: readonly (
    | AgentQuery<TContext>
    | AgentMutation<TContext>
  )[],
  context: TContext
): AiSdkTools {
  checkAgentDefinitions(queriesAndMutations)

  const tools: AiSdkTools["tools"] = {}
  const toolApproval: AiSdkTools["toolApproval"] = {}

  for (const { definition } of queriesAndMutations) {
    tools[definition.name] = tool({
      description: toDescription(definition),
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
        return parseOutput(definition, result)
      },
      inputSchema: toInputSchema(definition),
      // No `outputSchema`: AI SDK would check a stored chat's outputs again.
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
