---
"@zeno-lib/ai": minor
---

`createMcpRoute` takes `queries` instead of `tools`, and `writes` splits in two: its `tools` list is
now `mutations`, a plain list like `queries`, and its settings move to `approval`, which holds
`secret`, `markUsed`, `ttlSeconds` and `enabled`. `enabled` is now required: left out, it served
every client, so a plain MCP client listed `apply_change` to its model. Without an `enabled`
function, the route throws when it is built. `approval: undefined` serves queries only, as
`writes: undefined` did. `McpWrites` is now `McpApproval` and holds only those four settings, and
the errors name `approval.secret` and `approval.ttlSeconds`. `AgentWrite`, `AgentWriteDefinition`
and `McpWriterContext` are now `AgentMutation`, `AgentMutationDefinition` and `McpMutationContext`,
with no aliases. `AgentMutation` now comes from `@zeno-lib/ai`, beside `AgentQuery`, where
`AgentWrite` came from `@zeno-lib/ai/mcp`. It needs `@zeno-lib/db` 0.24.0, whose `definition.kind`
values its types match.
