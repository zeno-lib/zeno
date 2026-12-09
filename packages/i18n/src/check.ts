import { readdirSync, readFileSync, statSync } from "node:fs"
import { basename, extname, join } from "node:path"

export type CheckMessagesOptions = {
  /**
   * Directories to search for message trees. Every directory under them that holds at least one
   * `<locale>.json` is a tree, so one root covers a flat bundle and nested per-document trees alike.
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
  /** Every tree directory found, sorted. */
  trees: string[]
  /** Sorted by file, then key. */
  issues: MessageIssue[]
}

type Messages = Record<string, unknown>

const SKIPPED_DIRS = new Set(["node_modules"])

function isObject(value: unknown): value is Messages {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Every directory under `dir`, itself included, that holds a `.json` file. */
function findTrees(dir: string, trees: string[]): void {
  const entries = readdirSync(dir, { withFileTypes: true })
  if (
    entries.some((entry) => entry.isFile() && extname(entry.name) === ".json")
  ) {
    trees.push(dir)
  }
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      !(entry.name.startsWith(".") || SKIPPED_DIRS.has(entry.name))
    ) {
      findTrees(join(dir, entry.name), trees)
    }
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

type LocaleFile =
  | { ok: true; keys: Set<string> }
  | { ok: false; reason: string }

function readLocaleFile(file: string): LocaleFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf-8"))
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

function localesIn(tree: string): string[] {
  return readdirSync(tree, { withFileTypes: true })
    .filter((entry) => entry.isFile() && extname(entry.name) === ".json")
    .map((entry) => basename(entry.name, ".json"))
}

/** The keys of each readable locale file of `tree`, and an issue for each missing or invalid one. */
function readTree(tree: string, locales: string[]) {
  const present = new Set(localesIn(tree))
  const issues: MessageIssue[] = []
  const files = new Map<string, Set<string>>()

  for (const locale of locales) {
    const file = join(tree, `${locale}.json`)
    const read: LocaleFile = present.has(locale)
      ? readLocaleFile(file)
      : { ok: false, reason: "" }
    if (read.ok) {
      files.set(file, read.keys)
    } else {
      issues.push(
        present.has(locale)
          ? { file, kind: "invalid-file", reason: read.reason }
          : { file, kind: "missing-file" }
      )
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
  tree: string,
  locales: string[],
  referenceLocale: string
): MessageIssue[] {
  const { files, issues } = readTree(tree, locales)

  // With no readable reference, the issue above is the only one to report: every key would read
  // as extra.
  const reference = files.get(join(tree, `${referenceLocale}.json`))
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

function compareIssues(a: MessageIssue, b: MessageIssue): number {
  const byFile = a.file.localeCompare(b.file)
  if (byFile !== 0) {
    return byFile
  }
  const keyA = "key" in a ? a.key : ""
  const keyB = "key" in b ? b.key : ""
  return keyA.localeCompare(keyB)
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
 * directory or holds no `.json` file, so a mistyped path can't pass. See the `zeno-i18n check`
 * command for the CLI wrapper.
 */
export function checkMessages(
  options: CheckMessagesOptions
): CheckMessagesResult {
  const { roots, referenceLocale } = options
  if (roots.length === 0) {
    throw new Error("No message directory given")
  }

  const trees: string[] = []
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
      throw new Error(`${root} is not a directory`)
    }
    const found: string[] = []
    findTrees(root, found)
    if (found.length === 0) {
      throw new Error(`${root} holds no <locale>.json file`)
    }
    trees.push(...found)
  }
  const uniqueTrees = [...new Set(trees)].sort()
  const locales = [...new Set(uniqueTrees.flatMap(localesIn))].sort()

  if (!locales.includes(referenceLocale)) {
    throw new Error(
      `No tree has the reference locale '${referenceLocale}'; found ${locales.join(", ")}`
    )
  }

  const issues = uniqueTrees
    .flatMap((tree) => checkTree(tree, locales, referenceLocale))
    .sort(compareIssues)

  return { issues, locales, ok: issues.length === 0, trees: uniqueTrees }
}
