import { defineConfig } from "tsdown"

export default defineConfig({
  clean: true,
  dts: true,
  entry: {
    check: "src/check.ts",
    cli: "src/cli.ts",
  },
})
