// What `run` resolves to on a query with `defaultFields`, and the output cut
// from it: only the ids and the fields the caller asked for.
import type { OutputSchemaInput, SerializesTo } from "../define-action.ts"
import type { Page } from "../pages.ts"
import type { AskedTree, Selection } from "./selection.ts"
import { stateOf } from "./selection.ts"
import type {
  AnyShape,
  FieldSchema,
  FieldShape,
  ListSpec,
  Nested,
} from "./shape.ts"
import { nestedOf } from "./shape.ts"
import type { FieldsSpec } from "./spec.ts"

/**
 * A list as `run` resolves to it: the rows it loaded, and how many rows the
 * list holds in all, counted where they are read.
 */
export interface RunList<TShape> {
  readonly items: readonly RunRecord<TShape>[]
  readonly total: number
}

type RunField<TField> =
  TField extends Nested<"list", infer TNested>
    ? RunList<TNested>
    : TField extends Nested<"record", infer TNested>
      ? RunRecord<TNested> | null
      : SerializesTo<OutputSchemaInput<TField>>

/**
 * A record as `run` resolves to it on a query with `defaultFields`: its `id`,
 * and the fields it loaded, as JSON or as `RunResultFor` allows (a `Date`
 * where a string goes). Other keys are allowed: the output keeps only the
 * fields asked for.
 */
export type RunRecord<TShape> = {
  readonly [TKey in keyof TShape as TKey extends "id" ? TKey : never]: RunField<
    TShape[TKey]
  >
} & {
  readonly [TKey in keyof TShape as TKey extends "id"
    ? never
    : TKey]?: RunField<TShape[TKey]>
}

interface PickContext {
  readonly everyRow: boolean
  readonly queryName: string
}

const missingFieldError = ({ queryName }: PickContext, path: string) =>
  new TypeError(`"${queryName}" left out ${path}, which the caller asked for`)

function pickRecord(
  context: PickContext,
  shape: AnyShape,
  tree: AskedTree,
  value: unknown,
  at: string
): Record<string, unknown> {
  const record = value as Readonly<Record<string, unknown>>
  const picked: Record<string, unknown> = { id: record.id }
  for (const [name, node] of tree) {
    const path = at ? `${at}.${name}` : name
    const field = record[name]
    if (field === undefined) {
      throw missingFieldError(context, path)
    }
    picked[name] =
      node === true
        ? field
        : pickNested(context, shape[name], node, field, path)
  }
  return picked
}

function pickNested(
  context: PickContext,
  field: FieldSchema | undefined,
  tree: AskedTree,
  value: unknown,
  path: string
): unknown {
  const nested = nestedOf(field)
  if (nested?.kind === "list") {
    return pickList(context, nested, tree, value, path)
  }
  return value === null
    ? null
    : pickRecord(context, nested?.shape ?? {}, tree, value, path)
}

// Each of `items`, a record of `shape`, with only the fields asked for.
const pickItems = (
  context: PickContext,
  shape: AnyShape,
  tree: AskedTree,
  items: readonly unknown[],
  path: string
) =>
  items.map((item, index) =>
    pickRecord(context, shape, tree, item, `${path}[${index}]`)
  )

function pickList(
  context: PickContext,
  list: ListSpec,
  tree: AskedTree,
  value: unknown,
  path: string
): Page<Record<string, unknown>> {
  const { items, total } = value as RunList<unknown>
  // A form that saved part of a list would delete the rest.
  if (context.everyRow && items.length < total) {
    throw new TypeError(
      `"${context.queryName}" loaded ${items.length} of the ${total} rows of ${path}, though every row was asked for`
    )
  }
  const kept = context.everyRow ? items : items.slice(0, list.limit)
  return {
    hasMore: total > kept.length,
    items: pickItems(context, list.shape, tree, kept, path),
    total,
  }
}

/**
 * The output of a query with `defaultFields`: what `run` resolved to, with only
 * the ids and the fields asked for, each list cut to its first rows.
 */
export function pickOutput(
  spec: FieldsSpec,
  selection: Selection<FieldShape>,
  result: unknown
): Record<string, unknown> | null {
  if (result === null || result === undefined) {
    return null
  }
  const { everyRow, tree } = stateOf(selection)
  return pickRecord(
    { everyRow, queryName: spec.queryName },
    spec.shape,
    tree,
    result,
    ""
  )
}

/** `pickOutput` for each item of a paged query's page. */
export function pickPage(
  spec: FieldsSpec,
  selection: Selection<FieldShape>,
  result: unknown
): Page<Record<string, unknown>> {
  const page = result as Page<unknown>
  const { everyRow, tree } = stateOf(selection)
  const context = { everyRow, queryName: spec.queryName }
  // Only the page's own keys: anything else `run` returned was not asked for.
  return {
    hasMore: page.hasMore,
    items: pickItems(context, spec.shape, tree, page.items, "items"),
    total: page.total,
  }
}
