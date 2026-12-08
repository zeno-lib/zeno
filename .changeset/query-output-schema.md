---
"@zeno-lib/db": minor
"@zeno-lib/ai": minor
---

`defineQuery` takes an optional `outputSchema`, which AI SDK and MCP tools send along and check every answer against. Over MCP, every query now sends its answer twice: as JSON text, like before, and as a JSON value in `structuredContent`. Breaking: `@zeno-lib/db` needs Zod 4.5.3 or later, a paged query's `schema` must be a `z.object()` from `zod` and its own checks now see `limit` and `offset`, and a tool whose schema has a `z.date()` throws when the tools are built. In `@zeno-lib/ai`, `ToolInputError` is now `InputValidationError`, `@zeno-lib/ai/tools` is now `@zeno-lib/ai/ai-sdk`, and the type `AgentTool` is gone: use `AgentQuery` or `AgentMutation`.
