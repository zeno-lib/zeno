// @vitest-environment node
import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

// The npm entries as an app gets them: the packed tarball installed under
// `node_modules`, outside the workspace, where nothing transpiles TypeScript.
const packageDir = join(import.meta.dirname, "..")
// What the built entries import at runtime, linked from this package's own
// install.
const runtimeDeps = ["@zeno-lib/supabase", "next"]

let appDir: string
let installed: string
let manifest: { exports: Record<string, string | Record<string, string>> }

beforeAll(() => {
  appDir = mkdtempSync(join(tmpdir(), "zeno-authentication-packed-"))
  // `build` made `dist/` already: packing without `prepack` leaves it alone.
  execFileSync(
    "pnpm",
    ["pack", "--ignore-scripts", "--pack-destination", appDir],
    { cwd: packageDir }
  )
  const tarball = readdirSync(appDir).find((file) => file.endsWith(".tgz"))
  if (!tarball) {
    throw new Error(`pnpm pack wrote no tarball to ${appDir}`)
  }
  installed = join(appDir, "node_modules/@zeno-lib/authentication")
  mkdirSync(installed, { recursive: true })
  execFileSync("tar", [
    "-xzf",
    join(appDir, tarball),
    "-C",
    installed,
    "--strip-components=1",
  ])
  for (const name of runtimeDeps) {
    const link = join(appDir, "node_modules", name)
    mkdirSync(dirname(link), { recursive: true })
    symlinkSync(realpathSync(join(packageDir, "node_modules", name)), link)
  }
  manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"))
})

afterAll(() => rmSync(appDir, { force: true, recursive: true }))

describe("the packed package", () => {
  it("ships every file its exports point at", () => {
    const targets = Object.values(manifest.exports).flatMap((target) =>
      typeof target === "string" ? [target] : Object.values(target)
    )
    expect(
      targets.filter((target) => !existsSync(join(installed, target)))
    ).toEqual([])
  })

  it("imports its entries from node_modules in plain Node", () => {
    const entries = Object.keys(manifest.exports).map((key) =>
      key.replace(".", "@zeno-lib/authentication")
    )
    // `next` has no exports map, so Node's ESM resolver can't find
    // `next/headers` the way a bundler does. Retry a failed `next/*` with the
    // extension: everything else resolves, or fails, as Node resolves it.
    const nextExtension = `import { registerHooks } from "node:module"
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (!specifier.startsWith("next/")) throw error
      return nextResolve(\`\${specifier}.js\`, context)
    }
  },
})`
    const script = [
      nextExtension,
      ...entries.map(
        (entry) =>
          `console.log(${JSON.stringify(entry)}, typeof (await import(${JSON.stringify(entry)})).getRoute)`
      ),
    ].join("\n")
    const output = execFileSync(
      process.execPath,
      ["--input-type=module", "--eval", script],
      { cwd: appDir, encoding: "utf8" }
    )
    expect(output.trim().split("\n")).toEqual(
      entries.map((entry) => `${entry} function`)
    )
  })
})
