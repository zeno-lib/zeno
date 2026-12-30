import type {
  StandardJSONSchemaV1,
  StandardSchemaV1,
} from "@standard-schema/spec"
import type { ChangeDescription, ChangeValue } from "@zeno-lib/db/next"

/** What every agent definition carries, read off the `definition` key. */
interface AgentDefinitionBase<TContext> {
  readonly description: string
  readonly invoke: (input: unknown, context: TContext) => Promise<unknown>
  readonly name: string
  /**
   * The definition's schema. A tool list checks that it implements Standard
   * JSON Schema when it is built.
   */
  readonly schema: object
}

/** The `definition` of a `defineQuery({ name, description, schema, run })` export. */
export interface AgentQueryDefinition<TContext>
  extends AgentDefinitionBase<TContext> {
  readonly kind: "query"
  /** The schema of what the query answers. */
  readonly outputSchema?: StandardSchemaWithJson
  readonly readOnly: true
}

/**
 * The `definition` of a `defineMutation` or `defineFormMutation` object-form
 * export built **with** a `describeChange`: a mutation the agent may only run
 * once the user has seen the change.
 */
export interface AgentMutationDefinition<TContext>
  extends AgentDefinitionBase<TContext> {
  readonly describe: (
    input: unknown,
    context: TContext
  ) => Promise<ChangeDescription | null>
  readonly describeChange: (db: never, input: never, context: never) => unknown
  readonly kind: "mutation" | "formMutation"
  /**
   * A mutation has none, so a tool list reads `outputSchema` off any
   * definition.
   */
  readonly outputSchema?: undefined
  readonly readOnly: false
}

export type AgentDefinition<TContext> =
  AgentQueryDefinition<TContext> | AgentMutationDefinition<TContext>

/** A query an agent may use: a `defineQuery` object-form export. */
export interface AgentQuery<TContext> {
  readonly definition: AgentQueryDefinition<TContext>
}

/**
 * A mutation an agent may use: a `defineMutation` or `defineFormMutation`
 * object-form export with a `describeChange`.
 */
export interface AgentMutation<TContext> {
  readonly definition: AgentMutationDefinition<TContext>
}

/** The schema shape both AI SDK and the MCP SDK take. */
export type StandardSchemaWithJson<TValue = unknown> = StandardSchemaV1<
  unknown,
  TValue
> &
  StandardJSONSchemaV1<unknown, unknown>

// A character that can break, reorder or hide text where the approval shows:
// C0 and C1 controls (newline, NEL), DEL, the Unicode line and paragraph
// separators, and the bidirectional marks and overrides.
const isUnsafeCharacter = (code: number) =>
  code < 0x20 ||
  (code >= 0x7f && code <= 0x9f) ||
  code === 0x20_28 ||
  code === 0x20_29 ||
  code === 0x20_0e ||
  code === 0x20_0f ||
  (code >= 0x20_2a && code <= 0x20_2e) ||
  (code >= 0x20_66 && code <= 0x20_69)

const replaceUnsafe = (text: string, replace: (code: number) => string) =>
  Array.from(text, (character) => {
    const code = character.charCodeAt(0)
    return isUnsafeCharacter(code) ? replace(code) : character
  }).join("")

/** A name on one line: each unsafe character becomes a space. */
export const singleLine = (text: string): string =>
  replaceUnsafe(text, () => " ")

/**
 * A value quoted as JSON, with what JSON leaves raw (U+2028, the bidi marks)
 * escaped as well. `null` reads `(empty)`.
 */
export const formatValue = (value: ChangeValue): string =>
  value === null
    ? "(empty)"
    : replaceUnsafe(
        JSON.stringify(value),
        (code) => `\\u${code.toString(16).padStart(4, "0")}`
      )

/**
 * The approval text for a change: the record on the first line, then one line
 * per field, old → new. Strings are quoted, with every character that could
 * break or reorder a line escaped, so a value read from the database can't add
 * a line that isn't a change.
 *
 * ```text
 * Post 12 (Launch notes)
 * title: "Draft" → "Launch notes"
 * publishedAt: (empty) → "2026-11-04"
 * ```
 */
export function formatChange(change: ChangeDescription): string {
  const entity = singleLine(change.entity).trim()
  if (change.changes.length === 0) {
    return `${entity}\n(no field changes)`
  }
  const lines = change.changes.map(
    ({ field, from, to }) =>
      `${singleLine(field)}: ${formatValue(from)} → ${formatValue(to)}`
  )
  return [entity, ...lines].join("\n")
}

/**
 * Whether `approved`, a `formatChange` text, starts from where `change` does:
 * the same fields, in the same order, each with the same `from`. The entity
 * line and each `to` are not compared, as `apply_change` compares a proposal:
 * the input decides `to`, and a `describeChange` may compute it when it reads.
 */
export function approvedFrom(
  approved: string,
  change: ChangeDescription
): boolean {
  const [, ...lines] = approved.split("\n")
  if (change.changes.length === 0) {
    return lines.length === 1 && lines[0] === "(no field changes)"
  }
  // A quoted value ends at its closing quote and JSON has no raw spaces, so a
  // different `from` can't share this prefix.
  return (
    lines.length === change.changes.length &&
    change.changes.every(({ field, from }, index) =>
      lines[index]?.startsWith(`${singleLine(field)}: ${formatValue(from)} → `)
    )
  )
}

const isFunction = (value: unknown): value is (...args: never[]) => unknown =>
  typeof value === "function"

/**
 * `value` as JSON text for a model. A `bigint` (a Drizzle `bigint` column in
 * `bigint` mode) becomes its decimal string instead of throwing.
 */
export function toJsonText(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? item.toString() : item
  )
}

/**
 * Checks the queries and mutations an agent may use when its tools are built:
 * one definition per name, a `describeChange` on every mutation, and a schema
 * the libraries can describe to a model. With `readOnly`, a mutation is refused
 * too.
 */
export function checkAgentDefinitions<TContext>(
  queriesAndMutations: readonly (
    | AgentQuery<TContext>
    | AgentMutation<TContext>
  )[],
  { readOnly = false }: { readOnly?: boolean } = {}
): void {
  const names = new Set<string>()
  for (const entry of queriesAndMutations) {
    const definition = entry.definition as AgentDefinition<TContext> | undefined
    if (!definition) {
      throw new TypeError(
        "An agent can only use an object-form export of defineQuery, defineMutation or defineFormMutation"
      )
    }
    const { name } = definition
    if (names.has(name)) {
      throw new TypeError(`Two agent definitions are named "${name}"`)
    }
    names.add(name)
    if (!definition.readOnly) {
      if (readOnly) {
        throw new TypeError(
          `"${name}" is a mutation, and only queries are served here`
        )
      }
      if (!isFunction(definition.describeChange)) {
        throw new TypeError(
          `"${name}" is a mutation, so it needs a describeChange: an approval must show the change`
        )
      }
    }
    // Converted now, so a schema JSON Schema can't express, such as a `Date`,
    // throws Zod's error when the tools are built, not when they are listed.
    toInputSchema(definition)["~standard"].jsonSchema.input({
      target: "draft-2020-12",
    })
    toOutputSchema(definition)?.["~standard"].jsonSchema.output({
      target: "draft-2020-12",
    })
  }
}

/** Whether `value` is an object that is not an array: a `Date` or a `Map` is one. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Drops the `additionalProperties: false` Zod writes on each object, so a
 * client with an old tool list takes an output with a key added since.
 */
function acceptNewKeys({
  jsonSchema,
}: {
  readonly jsonSchema: Record<string, unknown>
}): void {
  if (jsonSchema.additionalProperties === false) {
    // biome-ignore lint/performance/noDelete: Zod reads the keys, so the key must go.
    delete jsonSchema.additionalProperties
  }
}

// Whether `ref` is the `$ref` of `value` or of anything inside it.
const pointsTo = (value: unknown, ref: string): boolean => {
  if (Array.isArray(value)) {
    return value.some((item) => pointsTo(item, ref))
  }
  return (
    isRecord(value) &&
    (value.$ref === ref ||
      Object.values(value).some((item) => pointsTo(item, ref)))
  )
}

// A `$ref` to an entry under `$defs`, or `definitions` in draft-07.
const DEFS_REF = /^#\/(?:\$defs|definitions)\/[^/]+$/u

// The `$ref` at a schema's root, and the keys beside it. In draft-07, Zod puts
// the `$ref` in an `allOf`.
function splitRootRef(schema: Record<string, unknown>): {
  readonly $ref: unknown
  readonly siblings: Record<string, unknown>
} {
  const { $ref, ...siblings } = schema
  const { allOf, ...rest } = siblings
  const [only, ...more] = Array.isArray(allOf) ? allOf : []
  if (
    $ref === undefined &&
    more.length === 0 &&
    isRecord(only) &&
    Object.keys(only).length === 1
  ) {
    return { $ref: only.$ref, siblings: rest }
  }
  return { $ref, siblings }
}

/**
 * Replaces a root `$ref`, which Zod writes for a schema with an id, by its
 * entry, since model APIs take only an object there. Keys beside it win.
 */
function resolveRootRef(
  schema: Record<string, unknown>,
  followed = new Set<string>()
): Record<string, unknown> {
  const { $ref, siblings } = splitRootRef(schema)
  if (
    !(typeof $ref === "string" && DEFS_REF.test($ref)) ||
    followed.has($ref)
  ) {
    return schema
  }
  const [, defsKey = "", escapedName = ""] = $ref.split("/")
  const { [defsKey]: defs, ...others } = siblings
  const name = escapedName.replace(/~1/gu, "/").replace(/~0/gu, "~")
  const root = isRecord(defs) ? defs[name] : undefined
  if (!(isRecord(defs) && isRecord(root))) {
    return schema
  }
  const { [name]: _root, ...otherDefs } = defs
  const kept = pointsTo([root, otherDefs, others], $ref) ? defs : otherDefs
  const resolved: Record<string, unknown> = { ...root, ...others }
  if (Object.keys(kept).length > 0) {
    resolved[defsKey] = kept
  }
  return resolveRootRef(resolved, followed.add($ref))
}

/**
 * The definition's schema as AI SDK and the MCP SDK take it, **check-only**:
 * it validates, but hands the libraries back the raw input, not the parsed
 * output. Both libraries pass what `validate` returns to the tool, and the tool
 * runs the definition's `invoke` (or `describe`), which parses again. Parsing a
 * parsed value breaks a schema whose output is not valid input, such as a
 * `transform` from string to number.
 *
 * The vendor is not `zod`: AI SDK sends a Zod schema down its own path, which
 * parses with Zod directly and would return the output.
 */
export function toInputSchema(
  definition: Pick<AgentDefinitionBase<never>, "name" | "schema">
): StandardSchemaWithJson {
  const standard = (definition.schema as Partial<StandardSchemaWithJson>)[
    "~standard"
  ]
  if (
    !(isFunction(standard?.validate) && isFunction(standard.jsonSchema?.input))
  ) {
    throw new TypeError(
      `"${definition.name}" needs a schema that implements Standard Schema and Standard JSON Schema, such as Zod 4.5.3 or later`
    )
  }
  const { jsonSchema, validate } = standard
  return {
    "~standard": {
      jsonSchema: {
        input: (options) => resolveRootRef(jsonSchema.input(options)),
        output: (options) => resolveRootRef(jsonSchema.output(options)),
      },
      validate: async (value) => {
        const result = await validate(value)
        return result.issues ? result : { value }
      },
      vendor: "zeno-lib",
      version: 1,
    },
  }
}

/**
 * The `outputSchema` an MCP client gets, open to new keys, or nothing when the
 * definition has none, like a mutation. Its check lets every output through.
 */
export function toOutputSchema(
  definition: Pick<AgentDefinition<never>, "outputSchema">
): StandardSchemaWithJson | undefined {
  if (definition.outputSchema === undefined) {
    return
  }
  const { jsonSchema } = definition.outputSchema["~standard"]
  const convert = (options: StandardJSONSchemaV1.Options) =>
    resolveRootRef(
      jsonSchema.output({
        ...options,
        libraryOptions: {
          ...options.libraryOptions,
          override: acceptNewKeys,
        },
      })
    )
  return {
    "~standard": {
      jsonSchema: { input: convert, output: convert },
      validate: (value) => ({ value }),
      vendor: "zeno-lib",
      version: 1,
    },
  }
}

/**
 * The JSON Schema `toInputSchema` gives, with the schema's own `validate`,
 * for a route that keeps what it parsed.
 */
export function toInputParts(
  definition: Pick<AgentDefinitionBase<never>, "name" | "schema">
): Pick<StandardSchemaWithJson["~standard"], "jsonSchema" | "validate"> {
  return {
    jsonSchema: toInputSchema(definition)["~standard"].jsonSchema,
    validate: (definition.schema as StandardSchemaWithJson)["~standard"]
      .validate,
  }
}
