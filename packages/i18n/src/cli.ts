#!/usr/bin/env node
import { styleText } from "node:util"
import { runCheck } from "./commands/check.ts"

const USAGE = `Usage: zeno-i18n <command> [options]

Commands:
  check   Check that every locale of each message tree has the same keys

Run \`zeno-i18n check --help\` for a command's options.
`

function fail(message: string): never {
  console.error(styleText("red", message, { stream: process.stderr }))
  process.exit(1)
}

function main(): void {
  const [command, ...args] = process.argv.slice(2)

  switch (command) {
    case "check":
      runCheck(args)
      break
    case undefined:
    case "help":
    case "-h":
    case "--help":
      process.stdout.write(USAGE)
      break
    default:
      fail(`✗ Unknown command '${command}'\n\n${USAGE}`)
  }
}

try {
  main()
} catch (error) {
  fail(`✗ ${error instanceof Error ? error.message : String(error)}`)
}
