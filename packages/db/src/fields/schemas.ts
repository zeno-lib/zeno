// The schemas of a query with `defaultFields`: its input, which takes `fields`
// (and `rows` on the export of a query that isn't paged) and hands `run` its
// selection, the sentence on its lists' limits in its description, and the
// `outputSchema` its tool shows.
import * as z from "zod"
import type { ActionSchema, OutputSchema } from "../define-action.ts"
import { extendOwnSchema, nullAsMissing, withMetaOf } from "../query-schema.ts"
import { createSelection, treeOf } from "./selection.ts"
import type { AnyShape, FieldSchema, ListSpec } from "./shape.ts"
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
  paths,
  shape,
}: FieldsSpec) => {
  const nested = paths.find((path) => path.includes("."))
  const example = nested
    ? describeNestedPath(shape, nested)
    : `"${paths[0]}" is one field`
  const defaults =
    defaultFields.length > 0 ? defaultFields.join(", ") : "only the ids"
  return `Which fields to return, by path: ${example}. Ids always come back. Without fields: ${defaults}. "all" returns every field.`
}

// What a model reads when `fields` isn't the query's paths, so it can fix them.
const fieldsError =
  ({ paths, queryName }: FieldsSpec) =>
  ({ input }: { readonly input?: unknown }) => {
    if (!Array.isArray(input)) {
      return 'fields must be a list of paths, or "all"'
    }
    const unknownPaths = input.filter(
      (path) => !(typeof path === "string" && paths.includes(path))
    )
    const which = unknownPaths.map((path) => JSON.stringify(path)).join(", ")
    const verb = unknownPaths.length === 1 ? "is not a field" : "are not fields"
    return `${which} ${verb} of ${queryName}: pick from ${paths.join(", ")}`
  }

const fieldsArgument = (spec: FieldsSpec) =>
  z
    .preprocess(
      nullAsMissing,
      z
        .union([z.array(z.enum(spec.paths)), z.literal("all")], {
          error: fieldsError(spec),
        })
        .default([...spec.defaultFields])
    )
    .describe(describeFieldsArgument(spec))

const rowsArgument = z
  .literal("all", { error: 'rows must be "all"' })
  .optional()
  .describe(
    "Every row of each list asked for, instead of its first ones: for a form whose save deletes the rows it isn't sent"
  )

// `fields` as `run` receives it: a `Selection` of what the caller asked for.
const selectionOf = (spec: FieldsSpec, fields: unknown, everyRow: boolean) =>
  createSelection({
    everyRow,
    shape: spec.shape,
    tree: treeOf(
      spec.shape,
      fields === "all" ? spec.paths : (fields as readonly string[])
    ),
  })

/**
 * The query's own schema plus `fields`, which `run` receives as a `Selection`.
 * Tools and a paged query's export use it: neither loads every row.
 */
export const withFieldsSchema = (
  schema: ActionSchema<unknown, unknown>,
  spec: FieldsSpec
) =>
  extendOwnSchema(
    spec.queryName,
    schema,
    { fields: fieldsArgument(spec) },
    "defaultFields"
  ).transform(({ fields, ...rest }) => ({
    ...rest,
    fields: selectionOf(spec, fields, false),
  })) as unknown as ActionSchema<unknown, unknown>

/**
 * `withFieldsSchema` plus `rows`, for the export of a query that isn't paged: a
 * form asks for every row of each list with `rows: "all"`.
 */
export const withFieldsAndRowsSchema = (
  schema: ActionSchema<unknown, unknown>,
  spec: FieldsSpec
) =>
  extendOwnSchema(
    spec.queryName,
    schema,
    { fields: fieldsArgument(spec), rows: rowsArgument },
    "defaultFields"
  ).transform(({ fields, rows, ...rest }) => ({
    ...rest,
    fields: selectionOf(spec, fields, rows === "all"),
  })) as unknown as ActionSchema<unknown, unknown>

/**
 * What the description of a query with `defaultFields` adds: each list's
 * limit, or nothing for a query without lists. The `fields` argument describes
 * the paths and defaults.
 */
export const describeLists = (spec: FieldsSpec): string | undefined => {
  const lists = spec.paths.flatMap((path) => {
    const nested = nestedOf(fieldAt(spec.shape, path))
    return nested?.kind === "list" ? [`${nested.limit} for ${path}`] : []
  })
  return lists.length > 0
    ? `Each list holds only its first rows (up to ${lists.join(", ")}), with total (how many in all) and hasMore.`
    : undefined
}

const fieldAt = (shape: AnyShape, path: string): FieldSchema | undefined => {
  let field: FieldSchema | undefined
  let current: AnyShape | undefined = shape
  for (const name of path.split(".")) {
    field = current?.[name]
    current = nestedOf(field)?.shape
  }
  return field
}

// A list's output: its first rows, and how many it holds in all.
const listOutputSchema = (list: ListSpec) =>
  listSchemaOf(recordOutputSchema(list.shape))

// A field as the tool output holds it: a list or a record with only the fields
// asked for, which keeps what its own `.describe()` or `.meta()` says.
const fieldOutputSchema = (field: FieldSchema): z.ZodType => {
  const nested = nestedOf(field)
  if (!nested) {
    return field
  }
  return withMetaOf(
    nested.kind === "list"
      ? listOutputSchema(nested)
      : recordOutputSchema(nested.shape).nullable(),
    field
  )
}

// A record: its `id`, and each other field when it was asked for.
function recordOutputSchema(shape: AnyShape): z.ZodObject {
  return z.object(
    Object.fromEntries(
      Object.entries(shape).map(([name, field]) => [
        name,
        name === "id"
          ? fieldOutputSchema(field)
          : fieldOutputSchema(field).optional(),
      ])
    )
  )
}

/**
 * One record's `outputSchema`, as the tool of a query with `defaultFields`
 * shows it: `id`, and every other field optional, since the caller may not ask
 * for it. A paged query's page holds it as its items.
 */
export function toolFieldsOutputSchema(spec: FieldsSpec): OutputSchema {
  const { nullable, outputSchema } = spec
  const object = nullable
    ? (outputSchema as z.ZodNullable<z.ZodObject>).unwrap()
    : outputSchema
  const each = withMetaOf(recordOutputSchema(spec.shape), object)
  return nullable ? withMetaOf(each.nullable(), outputSchema) : each
}
