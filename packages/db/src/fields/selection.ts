// What `run` receives as `fields` on a query with `defaultFields`: the paths
// the caller asked for, as a tree it can ask about.
import type {
  AnyShape,
  FieldPath,
  FieldShape,
  Nested,
  NestedShape,
} from "./shape.ts"
import { nestedOf } from "./shape.ts"

// The names of `TShape`'s lists, or of its records, as `TKind` says.
type NestedFieldNames<TShape, TKind extends "list" | "record"> = {
  [TKey in keyof TShape & string]: TShape[TKey] extends Nested<TKind, unknown>
    ? TKey
    : never
}[keyof TShape & string]

type LeafName<TShape> = Exclude<
  keyof TShape & string,
  "id" | NestedFieldNames<TShape, "list" | "record">
>

type ColumnMap<TShape> = {
  readonly [TName in LeafName<TShape>]?: string | readonly string[]
}

type ColumnsOf<TMap> = { readonly id: true } & {
  readonly [TColumn in {
    [TName in keyof TMap]: TMap[TName] extends readonly (infer TEach)[]
      ? TEach & string
      : TMap[TName] & string
  }[keyof TMap]]: true
}

/** A list the caller asked for: its fields, and how many rows to load. */
export interface ListSelection<TShape> {
  readonly fields: Selection<TShape>
  /**
   * The rows to load, or `undefined` for every row (`rows: "all"`), as a
   * Drizzle `limit` takes it.
   */
  readonly limit: number | undefined
}

/**
 * What `run` receives as `fields` on a query with `defaultFields`: what the
 * caller asked for, so it loads only that. Drizzle types a row as if every
 * column and relation its Drizzle query names were loaded, so compute a field
 * only when `has` names it.
 */
export interface Selection<TShape> {
  /**
   * The `columns` of a Drizzle query: `id`, and for each field asked for, the
   * column (or columns) `map` says it reads.
   */
  readonly columns: <const TMap extends ColumnMap<TShape>>(
    map: TMap
  ) => ColumnsOf<TMap>
  /** Whether the caller asked for `path`, or for a field under it. */
  readonly has: (path: FieldPath<TShape>) => boolean
  /** The list `name`, or `undefined` when the caller didn't ask for it. */
  readonly list: <TName extends NestedFieldNames<TShape, "list">>(
    name: TName
  ) => ListSelection<NestedShape<TShape[TName]>> | undefined
  /** The record `name`, or `undefined` when the caller didn't ask for it. */
  readonly record: <TName extends NestedFieldNames<TShape, "record">>(
    name: TName
  ) => Selection<NestedShape<TShape[TName]>> | undefined
  /** The paths asked for, for a log. */
  readonly toJSON: () => string[]
}

// What was asked of one record: `true` for a field, the nested record's own
// tree for a list or a record.
export type AskedTree = Map<string, AskedTree | true>

const wholeTree = (shape: AnyShape): AskedTree =>
  treeOf(
    shape,
    Object.keys(shape).filter((name) => name !== "id")
  )

const addPath = (
  tree: AskedTree,
  shape: AnyShape,
  [name, ...rest]: string[]
) => {
  if (name === undefined) {
    return
  }
  const nested = nestedOf(shape[name])?.shape
  if (!nested) {
    tree.set(name, true)
    return
  }
  if (rest.length === 0) {
    tree.set(name, wholeTree(nested))
    return
  }
  const child = tree.get(name)
  const subtree =
    child instanceof Map ? child : new Map<string, AskedTree | true>()
  tree.set(name, subtree)
  addPath(subtree, nested, rest)
}

export function treeOf(shape: AnyShape, paths: readonly string[]): AskedTree {
  const tree: AskedTree = new Map()
  for (const path of paths) {
    addPath(tree, shape, path.split("."))
  }
  return tree
}

// A list or a record with no field besides `id` has an empty tree, so it
// writes its own path.
const leavesOf = (tree: AskedTree, at = ""): string[] =>
  [...tree].flatMap(([name, node]) =>
    node === true || node.size === 0
      ? [at + name]
      : leavesOf(node, `${at}${name}.`)
  )

interface SelectionState {
  readonly everyRow: boolean
  readonly shape: AnyShape
  readonly tree: AskedTree
}

const subtreeOf = (tree: AskedTree, name: string) => {
  const node = tree.get(name)
  return node instanceof Map ? node : undefined
}

// What each selection stands for, which `pickOutput` and `pickPage` read
// back. Out of the object, so `run` sees only the methods.
const selectionStates = new WeakMap<object, SelectionState>()

const columnsOf = (tree: AskedTree, map: Readonly<Record<string, unknown>>) => {
  const columns: Record<string, true> = { id: true }
  for (const [field, reads] of Object.entries(map)) {
    if (tree.has(field) && reads !== undefined) {
      const each = typeof reads === "string" ? [reads] : reads
      for (const column of each as readonly string[]) {
        columns[column] = true
      }
    }
  }
  return columns
}

export function createSelection(state: SelectionState): Selection<FieldShape> {
  const { everyRow, shape, tree } = state
  const below = (nested: AnyShape, subtree: AskedTree) =>
    createSelection({ everyRow, shape: nested, tree: subtree })
  const selection = {
    columns: (map: Readonly<Record<string, unknown>>) => columnsOf(tree, map),
    has: (path: string) => {
      let node: AskedTree | true | undefined = tree
      for (const name of path.split(".")) {
        node = node instanceof Map ? node.get(name) : undefined
      }
      return node !== undefined
    },
    list: (name: string) => {
      const nested = nestedOf(shape[name])
      const subtree = subtreeOf(tree, name)
      if (!(nested?.kind === "list" && subtree)) {
        return
      }
      return {
        fields: below(nested.shape, subtree),
        limit: everyRow ? undefined : nested.limit,
      }
    },
    record: (name: string) => {
      const nested = nestedOf(shape[name])
      const subtree = subtreeOf(tree, name)
      return nested?.kind === "record" && subtree
        ? below(nested.shape, subtree)
        : undefined
    },
    toJSON: () => leavesOf(tree),
  } as unknown as Selection<FieldShape>
  selectionStates.set(selection, state)
  return selection
}

// What `selection`, made by `createSelection`, stands for.
export const stateOf = (selection: Selection<FieldShape>) =>
  selectionStates.get(selection) as SelectionState
