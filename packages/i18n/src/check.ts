import type { Dirent } from "node:fs"
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { basename, join, resolve } from "node:path"

export type CheckMessagesOptions = {
  /**
   * Directories to search for message trees. Every directory under them that holds at least one
   * `<locale>.json` is a tree, so one root covers a flat bundle and nested per-document trees alike.
   * A JSON file whose name isn't a locale tag, such as `package.json`, is not a message file.
   */
  roots: string[]
  /** The locale every other locale is compared against, such as `en`. */
  referenceLocale: string
}

export type MessageIssue =
  /** `key` is in the reference locale's file of the tree, and not in `file`. */
  | { kind: "missing-key"; file: string; key: string }
  /** `key` is in `file`, and not in the reference locale's file of the tree. */
  | { kind: "extra-key"; file: string; key: string }
  /** Another tree has this locale, and this tree has no file for it. */
  | { kind: "missing-file"; file: string }
  /** The file is not JSON, or its top level is not an object. */
  | { kind: "invalid-file"; file: string; reason: string }

export type CheckMessagesResult = {
  /** True when no tree has an issue. */
  ok: boolean
  /** Every locale found, sorted. */
  locales: string[]
  /** Every tree directory found, as an absolute path, sorted. */
  trees: string[]
  /** Sorted by file, then key. */
  issues: MessageIssue[]
}

type Messages = Record<string, unknown>

const SKIPPED_DIRS = new Set(["node_modules"])

/**
 * A message file: a locale tag (a language subtag, then any script, region or variant subtags, as in
 * `en`, `pt-BR` or `zh-Hant`) and `.json`. Other JSON files, such as `package.json`, are not locales.
 */
const LOCALE_FILE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\.json$/u

type Tree = { dir: string; locales: Set<string> }

function isObject(value: unknown): value is Messages {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Whether `entry` is a file or a directory, following a symlink to what it points at. */
function entryKind(entry: Dirent, path: string): "dir" | "file" | undefined {
  const stats = entry.isSymbolicLink()
    ? statSync(path, { throwIfNoEntry: false })
    : entry
  if (stats?.isDirectory()) {
    return "dir"
  }
  return stats?.isFile() ? "file" : undefined
}

/**
 * Every directory under `dir`, itself included, that holds a `<locale>.json`, with its locales.
 * `visited` holds real paths, so a directory reached twice (two roots, or a symlink) is read once.
 */
function findTrees(dir: string, trees: Tree[], visited: Set<string>): void {
  const real = realpathSync(dir)
  if (visited.has(real)) {
    return
  }
  visited.add(real)

  const locales = new Set<string>()
  const subdirs: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    const kind = entryKind(entry, path)
    const locale = LOCALE_FILE.test(entry.name) && basename(entry.name, ".json")
    if (kind === "file" && locale) {
      locales.add(locale)
    } else if (
      kind === "dir" &&
      !(entry.name.startsWith(".") || SKIPPED_DIRS.has(entry.name))
    ) {
      subdirs.push(path)
    }
  }
  if (locales.size > 0) {
    trees.push({ dir, locales })
  }
  for (const subdir of subdirs) {
    findTrees(subdir, trees, visited)
  }
}

/**
 * The dotted path of every message, as next-intl reads it. An array or any other non-object value
 * is one message; an empty object holds none.
 */
function messageKeys(messages: Messages, prefix = ""): string[] {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return isObject(value) ? messageKeys(value, path) : [path]
  })
}

const BOM = /^\uFEFF/u

type LocaleFile =
  | { ok: true; keys: Set<string> }
  | { ok: false; reason: string }

function readLocaleFile(file: string): LocaleFile {
  let parsed: unknown
  try {
    // A byte order mark is valid in a JSON file a bundler loads, and `JSON.parse` rejects it.
    parsed = JSON.parse(readFileSync(file, "utf-8").replace(BOM, ""))
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    }
  }
  if (!isObject(parsed)) {
    return { ok: false, reason: "the top level is not an object" }
  }
  return { keys: new Set(messageKeys(parsed)), ok: true }
}

/** The keys of each readable locale file of `tree`, and an issue for each missing or invalid one. */
function readTree(tree: Tree, locales: string[]) {
  const issues: MessageIssue[] = []
  const files = new Map<string, Set<string>>()

  for (const locale of locales) {
    const file = join(tree.dir, `${locale}.json`)
    if (!tree.locales.has(locale)) {
      issues.push({ file, kind: "missing-file" })
      continue
    }
    const read = readLocaleFile(file)
    if (read.ok) {
      files.set(file, read.keys)
    } else {
      issues.push({ file, kind: "invalid-file", reason: read.reason })
    }
  }
  return { files, issues }
}

/** The keys of `keys` absent from `other`, as issues of `kind` on `file`. */
function keysMissingFrom(
  keys: Set<string>,
  other: Set<string>,
  file: string,
  kind: "missing-key" | "extra-key"
): MessageIssue[] {
  return [...keys]
    .filter((key) => !other.has(key))
    .map((key) => ({ file, key, kind }))
}

function checkTree(
  tree: Tree,
  locales: string[],
  referenceLocale: string
): MessageIssue[] {
  const { files, issues } = readTree(tree, locales)

  // With no readable reference, the issue above is the only one to report: every key would read
  // as extra.
  const reference = files.get(join(tree.dir, `${referenceLocale}.json`))
  if (!reference) {
    return issues
  }
  for (const [file, keys] of files) {
    issues.push(
      ...keysMissingFrom(reference, keys, file, "missing-key"),
      ...keysMissingFrom(keys, reference, file, "extra-key")
    )
  }
  return issues
}

/** Code-unit order, as `Array.prototype.sort` uses, so the order doesn't depend on the machine's locale. */
function byCodeUnit(a: string, b: string): number {
  if (a === b) {
    return 0
  }
  return a < b ? -1 : 1
}

function compareIssues(a: MessageIssue, b: MessageIssue): number {
  return (
    byCodeUnit(a.file, b.file) ||
    byCodeUnit("key" in a ? a.key : "", "key" in b ? b.key : "")
  )
}

/**
 * Compare every locale of each message tree under `roots` with the reference locale, and report
 * each key one has and the other lacks, each locale file a tree lacks, and each file that isn't a
 * JSON object.
 *
 * The locales are those of every `<locale>.json` found under all the roots, so a locale added to
 * one tree and forgotten in another reports a missing file.
 *
 * Pure: it returns a result and never calls `process.exit`. It throws when a root is not a
 * directory or holds no `<locale>.json` file, so a mistyped path can't pass. See the `zeno-i18n check`
 * command for the CLI wrapper.
 */
export function checkMessages(
  options: CheckMessagesOptions
): CheckMessagesResult {
  const { roots, referenceLocale } = options
  if (roots.length === 0) {
    throw new Error("No message directory given")
  }

  const trees: Tree[] = []
  const visited = new Set<string>()
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${root} is not a directory`)
    }
    // A root inside one already searched, or the same one spelled another way, adds nothing.
    if (visited.has(realpathSync(root))) {
      continue
    }
    const found: Tree[] = []
    findTrees(resolve(root), found, visited)
    if (found.length === 0) {
      throw new Error(`${root} holds no <locale>.json file`)
    }
    trees.push(...found)
  }
  trees.sort((a, b) => byCodeUnit(a.dir, b.dir))
  const locales = [
    ...new Set(trees.flatMap((tree) => [...tree.locales])),
  ].sort()

  if (!locales.includes(referenceLocale)) {
    throw new Error(
      `No tree has the reference locale '${referenceLocale}'; found ${locales.join(", ")}`
    )
  }

  const issues = trees
    .flatMap((tree) => checkTree(tree, locales, referenceLocale))
    .sort(compareIssues)

  return {
    issues,
    locales,
    ok: issues.length === 0,
    trees: trees.map((tree) => tree.dir),
  }
}
