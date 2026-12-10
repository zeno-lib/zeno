---
"@zeno-lib/db": minor
---

A paged query's `paged` must now be `true` or bounds, never a type parameter, so a helper takes `true | PageOptions` and types what it returns as `DefinedPagedQuery`, and written-out type arguments need `paged`'s type after `OutputSchema`. `paged` no longer takes `maxOffset`, so every page can be read. Delete it from your bounds. An empty `z.object({})` schema takes `limit` and `offset`, and `findPage` pages without a `where`.
