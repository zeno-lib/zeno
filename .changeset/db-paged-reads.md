---
"@zeno-lib/db": minor
---

A paged query's `paged` must now be `true` or bounds, never a type parameter, so a helper takes `true | PageOptions` and types what it returns as `DefinedPagedQuery`, and written-out type arguments need `paged`'s type after `OutputSchema`. A paged query answers `hasMore: false` once the next page would start past `maxOffset`, an empty `z.object({})` schema takes `limit` and `offset`, and `findPage` pages without a `where`.
