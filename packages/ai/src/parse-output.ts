import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { AgentDefinition } from "./agent-definitions.ts"
import { toJsonText } from "./agent-definitions.ts"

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

/** Thrown when an `outputSchema` refuses what its query returned. */
export class OutputValidationError extends Error {
  override readonly name = "OutputValidationError"
  /** The schema's issues, as Standard Schema reports them. */
  readonly issues: readonly StandardSchemaV1.Issue[]

  constructor(name: string, issues: readonly StandardSchemaV1.Issue[]) {
    super(
      `The output of "${name}" doesn't match its outputSchema: ${issues.map(describeIssue).join(", ")}`
    )
    this.issues = issues
  }
}

/**
 * What a query or a mutation returned, as the JSON an agent gets: with an
 * `outputSchema`, only the keys it lists. Throws an `OutputValidationError`
 * when the schema refuses it.
 */
export async function parseOutput(
  { name, outputSchema }: Pick<AgentDefinition<never>, "name" | "outputSchema">,
  result: unknown
): Promise<unknown> {
  const json: unknown = JSON.parse(toJsonText(result))
  if (!outputSchema) {
    return json
  }
  const parsed = await outputSchema["~standard"].validate(json)
  if (parsed.issues) {
    throw new OutputValidationError(name, parsed.issues)
  }
  return parsed.value
}
