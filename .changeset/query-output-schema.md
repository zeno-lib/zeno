---
"@zeno-lib/db": minor
"@zeno-lib/ai": minor
---

`@zeno-lib/db` now needs Zod 4.5.3 or later and a `z.object()` from `zod`, not `zod/mini`, as a paged query's `schema`, whose own checks now see `limit` and `offset`, and `@zeno-lib/ai` throws when it builds a tool whose schema has a part JSON Schema can't express, such as a `Date`, and answers every query over MCP with `structuredContent`. `defineQuery` takes an optional `outputSchema`, which AI SDK and MCP tools check each tool output against.
