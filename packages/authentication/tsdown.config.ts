import { defineConfig } from "tsdown"

export default defineConfig({
  clean: true,
  // Peers stay bare specifiers. `next` ships no exports map, so a resolved
  // `next/navigation` would be emitted as a file path that breaks on a `next`
  // with a strict exports map.
  deps: {
    neverBundle: [
      /^@supabase\//u,
      /^@zeno-lib\/supabase(?:\/|$)/u,
      /^next(?:\/|$)/u,
    ],
  },
  dts: true,
  // The npm entries only. Everything else under `src/` is registry source in
  // the consumer dialect (`@/components/ui/*`) and is not built.
  entry: {
    "callback/index": "src/callback/index.ts",
    "confirm/index": "src/confirm/index.ts",
  },
})
