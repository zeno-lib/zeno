import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { checkMessages } from "./check.ts"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "zeno-i18n-"))
})

afterEach(() => {
  rmSync(root, { force: true, recursive: true })
})

/** Write `files`, keyed by path under `root`; an object is written as JSON. */
function write(files: Record<string, unknown>): void {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(
      file,
      typeof content === "string" ? content : JSON.stringify(content)
    )
  }
}

const check = (referenceLocale = "en") =>
  checkMessages({ referenceLocale, roots: [root] })

describe("checkMessages", () => {
  it("reports a key missing deep in a nested namespace, with its file and full path", () => {
    write({
      "en.json": { App: { Hero: { cta: "Start", title: "Hi" } } },
      "fr.json": { App: { Hero: { title: "Salut" } } },
    })

    expect(check().issues).toEqual([
      { file: join(root, "fr.json"), key: "App.Hero.cta", kind: "missing-key" },
    ])
  })

  it("reports a key the reference lacks as extra", () => {
    write({
      "en.json": { App: { title: "Hi" } },
      "fr.json": { App: { subtitle: "Bonjour", title: "Salut" } },
    })

    expect(check().issues).toEqual([
      { file: join(root, "fr.json"), key: "App.subtitle", kind: "extra-key" },
    ])
  })

  it("reports a leaf in one locale that is a namespace in another as missing and extra", () => {
    write({
      "en.json": { App: { title: "Hi" } },
      "fr.json": { App: { title: { short: "Salut" } } },
    })

    expect(check().issues).toEqual([
      { file: join(root, "fr.json"), key: "App.title", kind: "missing-key" },
      {
        file: join(root, "fr.json"),
        key: "App.title.short",
        kind: "extra-key",
      },
    ])
  })

  it("treats an array as one message, whatever its length", () => {
    write({
      "en.json": { steps: ["One", "Two"] },
      "fr.json": { steps: ["Un"] },
    })

    expect(check().ok).toBe(true)
  })

  it("checks a flat bundle and the per-document trees nested under it as separate trees", () => {
    write({
      "en.json": { App: { title: "Hi" } },
      "fr.json": { App: { title: "Salut" } },
      "invoice/en.json": { total: "Total" },
      "invoice/fr.json": {},
      "receipt/en.json": { totals: { due: "Due" } },
      "receipt/fr.json": { totals: { due: "Dû" } },
    })

    const result = check()

    expect(result.trees).toEqual([
      root,
      join(root, "invoice"),
      join(root, "receipt"),
    ])
    expect(result.issues).toEqual([
      {
        file: join(root, "invoice", "fr.json"),
        key: "total",
        kind: "missing-key",
      },
    ])
  })

  it("reports a locale one tree has and another lacks as a missing file", () => {
    write({
      "en.json": { title: "Hi" },
      "fr.json": { title: "Salut" },
      "receipt/en.json": { title: "Receipt" },
    })

    expect(check().issues).toEqual([
      { file: join(root, "receipt", "fr.json"), kind: "missing-file" },
    ])
  })

  it("reports invalid JSON and a non-object file, and compares the rest", () => {
    write({
      "de.json": "{ not json",
      "en.json": { title: "Hi" },
      "fr.json": {},
      "it.json": ["Ciao"],
    })

    const { issues } = check()

    expect(issues.map(({ file, kind }) => [file, kind])).toEqual([
      [join(root, "de.json"), "invalid-file"],
      [join(root, "fr.json"), "missing-key"],
      [join(root, "it.json"), "invalid-file"],
    ])
  })

  it("throws on a root with no message file, so a wrong path can't pass", () => {
    mkdirSync(join(root, "empty"))

    expect(() =>
      checkMessages({ referenceLocale: "en", roots: [join(root, "empty")] })
    ).toThrow("holds no <locale>.json file")
    expect(() =>
      checkMessages({ referenceLocale: "en", roots: [join(root, "nope")] })
    ).toThrow("is not a directory")
  })

  it("throws when no tree has the reference locale", () => {
    write({ "fr.json": { title: "Salut" } })

    expect(() => check()).toThrow("reference locale 'en'")
  })
})
