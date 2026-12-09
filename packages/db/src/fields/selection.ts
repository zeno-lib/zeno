// What `run` receives as `fields` on a query with `defaultFields`: the paths
// the caller asked for, as a tree it can ask about.
import type { AnyShape, FieldPath, FieldSchema, FieldShape } from "./shape.ts"
import { nestedOf } from "./shape.ts"

/**
 * What `run` receives as `fields` on a query with `defaultFields`: what the
 * caller asked for. The output keeps only that, so `run` may load the whole
 * record, and asks `has` only to skip a slow part.
 */
export interface Selection<TShape> {
  /** Whether the caller asked for `path`, or for a field under it. */
  readonly has: (path: FieldPath<TShape>) => boolean
  /** The paths asked for, for a log. */
  readonly toJSON: () => string[]
}

/** What the caller asked of one record: each field it asked for, by name. */
export type AskedTree = ReadonlyMap<string, AskedField>

/** A field the caller asked for: a list or a record with what it asked of it. */
export type AskedField =
  // An agent gets `limit` of the list's rows.
  | { readonly kind: "list"; readonly limit: number; readonly tree: AskedTree }
  | { readonly kind: "record"; readonly tree: AskedTree }
  | { readonly kind: "value" }

/** What a caller passes as `fields`, once checked. */
export type AskedPaths = readonly string[] | "all"

// What `paths` asks of the field `name`: all of it when they name the field
// itself, the paths they name under it, or `undefined` for nothing.
const askedUnder = (
  paths: AskedPaths,
  name: string
): AskedPaths | undefined => {
  if (paths === "all" || paths.includes(name)) {
    return "all"
  }
  const prefix = `${name}.`
  const under = paths.filter((path) => path.startsWith(prefix))
  return under.length > 0
    ? under.map((path) => path.slice(prefix.length))
    : undefined
}

/** What `paths` asks of a record of `shape`. */
export function askedTreeOf(shape: AnyShape, paths: AskedPaths): AskedTree {
  const tree = new Map<string, AskedField>()
  for (const [name, field] of Object.entries(shape)) {
    const asked = askedUnder(paths, name)
    // Ids always come back, so none is asked for.
    if (asked && name !== "id") {
      tree.set(name, askedFieldOf(field, asked))
    }
  }
  return tree
}

function askedFieldOf(field: FieldSchema, paths: AskedPaths): AskedField {
  const nested = nestedOf(field)
  if (!nested) {
    return { kind: "value" }
  }
  const tree = askedTreeOf(nested.shape, paths)
  if (nested.kind === "list") {
    return { kind: "list", limit: nested.limit, tree }
  }
  return { kind: "record", tree }
}

// Every path in `tree`: a list or a record, then the paths under it.
const pathsIn = (tree: AskedTree, at = ""): string[] =>
  [...tree].flatMap(([name, field]) => {
    const path = at + name
    return field.kind === "value"
      ? [path]
      : [path, ...pathsIn(field.tree, `${path}.`)]
  })

// The paths of `paths` with none under them: a list or a record is left out
// when the fields asked of it are there.
const withoutParents = (paths: readonly string[]) =>
  paths.filter((path) => !paths.some((other) => other.startsWith(`${path}.`)))

/** The `fields` a query's `run` receives, with the tree the pick reads. */
export interface AskedSelection extends Selection<FieldShape> {
  readonly tree: AskedTree
}

/** The selection of what `tree` says was asked. */
export function createSelection(tree: AskedTree): AskedSelection {
  const paths = pathsIn(tree)
  return {
    has: (path: string) => paths.includes(path),
    toJSON: () => withoutParents(paths),
    tree,
  }
}
