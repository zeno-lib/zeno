---
"@zeno-lib/db": minor
---

`defineAction` and `defineFormAction` take an `allow` check, run on every path before the handler.

`definition.describe` now always parses its input and runs `allow`, so invalid input throws even for an action without `describeChange`, where it used to resolve `null`.
