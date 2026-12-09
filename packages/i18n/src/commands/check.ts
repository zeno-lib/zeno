import { relative } from "node:path"
import { parseArgs, styleText } from "node:util"
import type { MessageIssue } from "../check.ts"
import { checkMessages } from "../check.ts"

const DEFAULT_REFERENCE = "en"

const USAGE = `Usage: zeno-i18n check [options] <dir>...

Compare every locale of each message tree under <dir> with the reference
locale. A tree is any directory holding <locale>.json files (en.json,
pt-BR.json), so one <dir> covers a flat bundle and nested trees alike, and
other JSON files such as package.json are ignored. Exits 1 on any missing or extra
key, missing locale file or invalid JSON.

Options:
  -r, --reference <locale>  Locale the others are compared to (default: ${DEFAULT_REFERENCE})
  -h, --help                Show this help
`

const LABELS: Record<MessageIssue["kind"], string> = {
  "extra-key": "extra  ",
  "invalid-file": "invalid",
  "missing-file": "no file",
  "missing-key": "missing",
}

function detail(issue: MessageIssue): string {
  switch (issue.kind) {
    case "missing-key":
    case "extra-key":
      return issue.key
    case "invalid-file":
      return issue.reason
    case "missing-file":
      return "this tree has no file for the locale"
    default:
      return ""
  }
}

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`

/** Run the `zeno-i18n check` subcommand. `argv` is the args after the command. */
export function runCheck(argv: string[]): void {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    args: argv,
    options: {
      help: { short: "h", type: "boolean" },
      reference: { default: DEFAULT_REFERENCE, short: "r", type: "string" },
    },
  })

  if (values.help) {
    process.stdout.write(USAGE)
    return
  }
  if (positionals.length === 0) {
    throw new Error(`Give at least one message directory\n\n${USAGE}`)
  }

  const result = checkMessages({
    referenceLocale: values.reference ?? DEFAULT_REFERENCE,
    roots: positionals,
  })
  const summary = `${plural(result.trees.length, "tree")}, ${result.locales.join(", ")}`

  if (result.ok) {
    const check = styleText("green", "✓")
    console.log(
      `${check} Every locale has every message ${styleText("dim", `(${summary})`)}`
    )
    return
  }

  // Style against stderr, where these lines are printed, so color is only emitted when stderr
  // itself is a color-capable TTY.
  const red = (text: string) =>
    styleText("red", text, { stream: process.stderr })
  const dim = (text: string) =>
    styleText("dim", text, { stream: process.stderr })

  console.error(
    red(`✗ ${plural(result.issues.length, "message issue")}`) +
      dim(` (${summary})`)
  )
  let previous = ""
  for (const issue of result.issues) {
    const { file } = issue
    if (file !== previous) {
      previous = file
      console.error(`\n  ${relative(process.cwd(), file)}`)
    }
    console.error(`    ${red(LABELS[issue.kind])}  ${detail(issue)}`)
  }
  if (result.issues.some((issue) => issue.kind.endsWith("-key"))) {
    console.error("")
    console.error(
      dim(
        `Add each missing message to its file, and remove each extra one or add it to the ${values.reference} file too.`
      )
    )
  }
  // Not `process.exit(1)`, which can cut off a long list still buffered for a piped stderr.
  process.exitCode = 1
}
