import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { StandardSchemaWithJson } from "./agent-definitions.ts"
import { describeIssue } from "./parse-output.ts"

/** How a tool call ended: its result, or why it failed. */
export type McpToolOutcome =
  | {
      readonly ok: true
      /**
       * What `definition.invoke` returned, before it became JSON text. For a
       * mutation's propose tool, `{ change, proposalId }`: what it showed the
       * user, and the proposal's id.
       */
      readonly result: unknown
    }
  | {
      readonly ok: false
      /**
       * What the tool threw, or an `InputValidationError` when its schema
       * refused the input and it never ran. A schema that throws is reported
       * with what it threw. `apply_change` reports a proposal it refused with a
       * `ProposalRefusedError`.
       */
      readonly error: unknown
    }

/**
 * One `tools/call` of a served tool, as `onToolCall` receives it: what was
 * asked, how it ended and how long it took.
 */
export type McpToolCall = McpToolOutcome & {
  /** The tool's name: its definition's `name`, or `apply_change`. */
  readonly name: string
  /**
   * The input as the tool's schema parsed it, defaults filled in (a paged
   * query's `limit` and `offset`). When the schema refused it, the arguments
   * the client sent. For `apply_change`, once its proposal verifies,
   * `{ proposalId, tool, input }`: the mutation it applies, and the input the
   * model sent that mutation, unparsed.
   */
  readonly input: unknown
  /** From the input's validation to the tool's output, in milliseconds. */
  readonly durationMs: number
}

/**
 * What `onToolCall` reports when a tool's schema refuses the input: the tool
 * never ran, and the client got the MCP SDK's `Input validation error` for the
 * same issues.
 */
export class InputValidationError extends Error {
  override readonly name = "InputValidationError"
  /** The schema's issues, as Standard Schema reports them. */
  readonly issues: readonly StandardSchemaV1.Issue[]

  constructor(name: string, issues: readonly StandardSchemaV1.Issue[]) {
    super(
      `The input of "${name}" doesn't match its schema: ${issues.map(describeIssue).join(", ")}`
    )
    this.issues = issues
  }
}

// What a served tool's input validates to: the raw input, which `invoke`
// parses itself, the parsed input, for `onToolCall`, and when validation
// began, for its duration.
export type CheckedInput = {
  readonly input: unknown
  readonly parsed: unknown
  readonly startedAt: number
}

export type Validate = StandardSchemaWithJson["~standard"]["validate"]
export type JsonSchema = StandardSchemaWithJson["~standard"]["jsonSchema"]

/** One request's view of `onToolCall`, bound to the caller's context. */
export type CallReporting = {
  /** Reports a call that began at `startedAt`. Awaited, never thrown. */
  ended: (
    name: string,
    input: unknown,
    startedAt: number,
    outcome: McpToolOutcome
  ) => Promise<void>
  /**
   * A tool's input schema like `toInputSchema`'s, that also reports a
   * refusal. The MCP SDK still refuses the call; this only watches.
   */
  schema: (
    name: string,
    jsonSchema: JsonSchema,
    validate: Validate
  ) => StandardSchemaWithJson<CheckedInput>
}

export function createCallReporting<TContext>(
  context: TContext,
  onToolCall:
    | ((call: McpToolCall, context: TContext) => void | Promise<void>)
    | undefined,
  onError: ((error: Error) => void) | undefined
): CallReporting {
  const reportError = (error: unknown) => {
    try {
      onError?.(error instanceof Error ? error : new Error(String(error)))
    } catch {
      // A failing `onError` must not change the tool's output either.
    }
  }

  // Awaited, never thrown: the client gets the same output whatever it does.
  const ended: CallReporting["ended"] = async (
    name,
    input,
    startedAt,
    outcome
  ) => {
    if (!onToolCall) {
      return
    }
    try {
      await onToolCall(
        { ...outcome, durationMs: performance.now() - startedAt, input, name },
        context
      )
    } catch (error) {
      reportError(error)
    }
  }

  return {
    ended,
    schema: (name, jsonSchema, validate) => ({
      "~standard": {
        jsonSchema,
        validate: async (input) => {
          const startedAt = performance.now()
          let result: StandardSchemaV1.Result<unknown>
          try {
            result = await validate(input)
          } catch (error) {
            await ended(name, input, startedAt, { error, ok: false })
            throw error
          }
          // Refused only with an issue, as the MCP SDK reads it.
          if (result.issues?.length) {
            await ended(name, input, startedAt, {
              error: new InputValidationError(name, result.issues),
              ok: false,
            })
            return result
          }
          return {
            value: {
              input,
              parsed: (result as StandardSchemaV1.SuccessResult<unknown>).value,
              startedAt,
            },
          }
        },
        vendor: "zeno-lib",
        version: 1,
      },
    }),
  }
}
