import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { AgentDefinition } from "./agent-tools.ts"
import { toJsonText } from "./agent-tools.ts"

// `limit: Too big`: the field first, so a stored message says which one.
export const describeIssue = ({
  message,
  path = [],
}: StandardSchemaV1.Issue) => {
  const field = path
    .map((segment) =>
      String(typeof segment === "object" ? segment.key : segment)
    )
    .join(".")
  return field ? `${field}: ${message}` : message
}

/** What a query throws when its `outputSchema` refuses what it returned. */
export class ToolOutputError extends Error {
  override readonly name = "ToolOutputError"
  /** The schema's issues, as Standard Schema reports them. */
  readonly issues: readonly StandardSchemaV1.Issue[]

  constructor(tool: string, issues: readonly StandardSchemaV1.Issue[]) {
    super(
      `The output of tool ${tool} doesn't match its outputSchema: ${issues.map(describeIssue).join(", ")}`
    )
    this.issues = issues
  }
}

/** What a tool sends: the JSON value, and the same JSON as text. */
export type ToolOutput = { readonly text: string; readonly value: unknown }

/**
 * The tool output for what a query returned: its JSON, parsed by its
 * `outputSchema`. Throws a `ToolOutputError` when the schema refuses it.
 */
export async function toToolOutput(
  definition: Pick<AgentDefinition<never>, "name" | "outputSchema">,
  result: unknown
): Promise<ToolOutput> {
  const text = toJsonText(result)
  if (definition.outputSchema === undefined) {
    return { text, value: JSON.parse(text) }
  }
  const { validate } = definition.outputSchema["~standard"]
  const checked = await validate(JSON.parse(text))
  if (checked.issues) {
    throw new ToolOutputError(definition.name, checked.issues)
  }
  // The schema's output as JSON, so `value` matches `text` even where a
  // transform returns a value JSON writes differently, such as a `Date`.
  const checkedText = toJsonText(checked.value)
  return { text: checkedText, value: JSON.parse(checkedText) }
}
