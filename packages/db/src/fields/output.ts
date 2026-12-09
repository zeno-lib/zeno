// What `run` resolves to on a query with `defaultFields`, and the output cut
// from it: only the ids and the fields the caller asked for.
import type { OutputSchemaInput, SerializesTo } from "../definitions.ts"
import type { Page } from "../pages.ts"
import { mapPage } from "../pages.ts"
import type { AskedField, AskedTree } from "./selection.ts"
import type { Nested } from "./shape.ts"

type RunField<TField> =
  TField extends Nested<"list", infer TNested>
    ? readonly RunRecord<TNested>[]
    : TField extends Nested<"record", infer TNested>
      ? RunRecord<TNested> | null
      : SerializesTo<OutputSchemaInput<TField>>

/**
 * A record as `run` resolves to it on a query with `defaultFields`: its `id`,
 * and the fields it loaded, as JSON or as `RunResultFor` allows (a `Date`
 * where a string goes). Other keys are allowed: the output keeps only the
 * fields asked for, each as `run` returned it.
 */
export type RunRecord<TShape> = {
  readonly [TKey in keyof TShape & "id"]: RunField<TShape[TKey]>
} & {
  readonly [TKey in Exclude<keyof TShape, "id">]?: RunField<TShape[TKey]>
}

// A record with only its `id` and the fields asked for.
type PickedRecord = Record<string, unknown>

// `value` with its `id` and the fields asked for. `at` starts each path an
// error names.
function pickRecord(
  queryName: string,
  tree: AskedTree,
  value: unknown,
  at = ""
): PickedRecord {
  const record = value as Readonly<Record<string, unknown>>
  const picked: PickedRecord = { id: record.id }
  for (const [name, field] of tree) {
    picked[name] = pickField(queryName, field, record[name], at + name)
  }
  return picked
}

function pickField(
  queryName: string,
  field: AskedField,
  value: unknown,
  path: string
): unknown {
  if (value === undefined) {
    throw new TypeError(
      `"${queryName}" left out ${path}, which the caller asked for`
    )
  }
  if (field.kind === "list") {
    return pickRows(queryName, field.tree, value as readonly unknown[], path)
  }
  if (field.kind === "record" && value !== null) {
    return pickRecord(queryName, field.tree, value, `${path}.`)
  }
  return value
}

const pickRows = (
  queryName: string,
  tree: AskedTree,
  rows: readonly unknown[],
  path: string
) =>
  rows.map((row, index) =>
    pickRecord(queryName, tree, row, `${path}[${index}].`)
  )

/**
 * What your own code gets from a query with `defaultFields`: what `run`
 * resolved to, with only the ids and the fields asked for.
 */
export function pickOutput(
  queryName: string,
  tree: AskedTree,
  result: unknown
): PickedRecord | null {
  if (result === null || result === undefined) {
    return null
  }
  return pickRecord(queryName, tree, result)
}

/** `pickOutput` for each item of a paged query's page. */
export function pickPage(
  queryName: string,
  tree: AskedTree,
  result: unknown
): Page<PickedRecord> {
  // Only the page's own keys: anything else `run` returned was not asked for.
  const { hasMore, items, total } = result as Page<unknown>
  return { hasMore, items: pickRows(queryName, tree, items, "items"), total }
}

// `record` with each list as a page of its first rows.
function pageLists(tree: AskedTree, record: PickedRecord): PickedRecord {
  const paged = { ...record }
  for (const [name, field] of tree) {
    paged[name] = pageField(field, record[name])
  }
  return paged
}

function pageField(field: AskedField, value: unknown): unknown {
  if (field.kind === "list") {
    const rows = value as readonly PickedRecord[]
    const firstRows = rows.slice(0, field.limit)
    return {
      hasMore: rows.length > firstRows.length,
      items: firstRows.map((row) => pageLists(field.tree, row)),
      total: rows.length,
    }
  }
  if (field.kind === "record" && value !== null) {
    return pageLists(field.tree, value as PickedRecord)
  }
  return value
}

/** `pickOutput` for an agent, which gets each list's first rows. */
export function pickAgentOutput(
  queryName: string,
  tree: AskedTree,
  result: unknown
): PickedRecord | null {
  const record = pickOutput(queryName, tree, result)
  if (record === null) {
    return null
  }
  return pageLists(tree, record)
}

/** `pickPage` for an agent, which gets each list's first rows. */
export const pickAgentPage = (
  queryName: string,
  tree: AskedTree,
  result: unknown
): Page<PickedRecord> =>
  mapPage(pickPage(queryName, tree, result), (item) => pageLists(tree, item))
