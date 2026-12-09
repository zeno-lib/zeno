// The schemas of a query with `defaultFields`: its input, which takes `fields`
// and hands `run` its selection, the sentence on its lists' limits in its
// description, and the `outputSchema` its tool shows.
import * as z from "zod"
import type { DefinitionSchema, OutputSchema } from "../definitions.ts"
import { extendOwnSchema, nullAsMissing, withMetaOf } from "../query-schema.ts"
import type { AskedPaths } from "./selection.ts"
import { askedTreeOf, createSelection } from "./selection.ts"
import type { AnyShape, FieldSchema } from "./shape.ts"
import { listSchemaOf, nestedOf } from "./shape.ts"
import type { FieldsSpec } from "./spec.ts"

// A nested path as an example: the whole of a list is every field of each row,
// and the whole of a record every field of it.
const describeNestedPath = (shape: AnyShape, path: string) => {
  const head = path.slice(0, path.indexOf("."))
  const whole =
    nestedOf(shape[head])?.kind === "list"
      ? "every field of each row"
      : "every field of it"
  return `"${head}" is ${whole}, "${path}" one`
}

// What a model reads of the `fields` argument.
const describeFieldsArgument = ({
  defaultFields,
  object,
  paths,
}: FieldsSpec) => {
  const nested = paths.find((path) => path.includes("."))
  const example = nested
    ? describeNestedPath(object.shape, nested)
    : `"${paths[0]}" is one field`
  const defaults =
    defaultFields.length > 0 ? defaultFields.join(", ") : "only the ids"
  return `Which fields to return, by path: ${example}. Ids always come back. Without fields: ${defaults}. "all" returns every field.`
}

/** How many unknown paths an error names: a list can hold any number. */
const NAMED_PATHS = 10

// What a model reads when `fields` holds paths the query doesn't have.
const unknownPathsMessage = (
  { paths, queryName }: FieldsSpec,
  unknownPaths: readonly unknown[]
) => {
  const named = unknownPaths
    .slice(0, NAMED_PATHS)
    .map((path) => JSON.stringify(path))
    .join(", ")
  const rest = unknownPaths.length - NAMED_PATHS
  const more = rest > 0 ? ` and ${rest} more` : ""
  const verb = unknownPaths.length === 1 ? "is not a field" : "are not fields"
  return `${named}${more} ${verb} of ${queryName}: pick from ${paths.join(", ")}`
}

// The paths are looked up before Zod reads them: for each unknown one, its
// enum would write an issue that lists every path of the query. Each known
// path goes on once, however often the list repeats it.
const fieldsArgument = (spec: FieldsSpec) => {
  const known = new Set<unknown>(spec.paths)
  return z
    .preprocess(
      (value, context) => {
        if (!Array.isArray(value)) {
          return nullAsMissing(value)
        }
        const unknownPaths = value.filter((path) => !known.has(path))
        if (unknownPaths.length === 0) {
          return [...new Set(value)]
        }
        context.addIssue({
          code: "custom",
          message: unknownPathsMessage(spec, unknownPaths),
        })
        return z.NEVER
      },
      z
        .union([z.array(z.enum(spec.paths)), z.literal("all")], {
          error: 'fields must be a list of paths, or "all"',
        })
        .default([...spec.defaultFields])
    )
    .describe(describeFieldsArgument(spec))
}

/** The query's own schema plus `fields`, which `run` receives as a `Selection`. */
export const withFieldsSchema = (
  schema: DefinitionSchema<unknown, unknown>,
  spec: FieldsSpec
) =>
  extendOwnSchema(
    spec.queryName,
    schema,
    { fields: fieldsArgument(spec) },
    "defaultFields"
  ).transform(({ fields, ...own }) => ({
    ...own,
    fields: createSelection(
      askedTreeOf(spec.object.shape, fields as AskedPaths)
    ),
  }))

// Each list of `shape` with its limit, such as "50 for debts".
const listLimits = (shape: AnyShape, at = ""): string[] =>
  Object.entries(shape).flatMap(([name, field]) => {
    const nested = nestedOf(field)
    if (!nested) {
      return []
    }
    const path = at + name
    const inside = listLimits(nested.shape, `${path}.`)
    return nested.kind === "list"
      ? [`${nested.limit} for ${path}`, ...inside]
      : inside
  })

/**
 * The description of a query with `defaultFields`: its own, and each list's
 * limit if it has lists. The `fields` argument describes the paths and
 * defaults.
 */
export const describeFieldsQuery = (
  description: string,
  { object }: FieldsSpec
) => {
  const limits = listLimits(object.shape)
  if (limits.length === 0) {
    return description
  }
  return `${description} Each list holds only its first rows (up to ${limits.join(", ")}), with total (how many in all) and hasMore.`
}

// A field as the tool output holds it: a list or a record with only the fields
// asked for, which keeps what its own `.describe()` or `.meta()` says.
const fieldOutputSchema = (field: FieldSchema): z.ZodType => {
  const nested = nestedOf(field)
  if (!nested) {
    return field
  }
  const record = recordOutputSchema(nested.shape)
  const output =
    nested.kind === "list" ? listSchemaOf(record) : record.nullable()
  return withMetaOf(output, field)
}

// A record: its `id`, and each other field when it was asked for.
function recordOutputSchema(shape: AnyShape): z.ZodObject {
  const fields = Object.entries(shape).map(([name, field]) => {
    const output = fieldOutputSchema(field)
    return [name, name === "id" ? output : output.optional()]
  })
  return z.object(Object.fromEntries(fields))
}

/**
 * One record's `outputSchema`, as the tool of a query with `defaultFields`
 * shows it: `id`, and every other field optional, since the caller may not ask
 * for it. A paged query's page holds it as its items.
 */
export function fieldsOutputSchemaOf({
  object,
  outputSchema,
}: FieldsSpec): OutputSchema {
  const record = withMetaOf(recordOutputSchema(object.shape), object)
  if (outputSchema === object) {
    return record
  }
  return withMetaOf(record.nullable(), outputSchema)
}
