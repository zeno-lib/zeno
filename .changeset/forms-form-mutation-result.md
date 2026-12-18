---
"@zeno-lib/forms": minor
---

`ActionResult`, `ActionError`, `ActionIssue`, `toActionError` and `applyActionError` are now
`FormMutationResult`, `FormMutationError`, `SchemaIssue`, `toFormMutationError` and
`applyFormMutationError`, after `@zeno-lib/db`'s `defineFormMutation`, with no aliases, and
`@zeno-lib/forms/lib/action-result` moves to `@zeno-lib/forms/lib/form-mutation-result`.
`submitAction` and its options keep their names.
