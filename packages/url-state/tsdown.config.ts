import { defineConfig } from "tsdown"

export default defineConfig({
  clean: true,
  // A bundled copy of nuqs or React would read a different adapter and context from the app's.
  deps: {
    neverBundle: [/^nuqs(?:\/|$)/u, /^next(?:\/|$)/u, /^react(?:\/|$)/u],
  },
  dts: true,
  entry: {
    parsers: "src/parsers.ts",
    "stored-query-states": "src/stored-query-states.ts",
  },
})
