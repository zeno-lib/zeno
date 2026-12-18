---
"@zeno-lib/db": minor
---

`defineAction` and `defineFormAction` are now `defineMutation` and `defineFormMutation`, with no
aliases. Their types are renamed to match: `DefineAction`, `DefineFormAction`, `ActionOptions`,
`ActionDefinition`, `FormActionOptions`, `FormActionDefinition` and `FormActionSchema` are now
`DefineMutation`, `DefineFormMutation`, `MutationOptions`, `MutationDefinition`,
`FormMutationOptions`, `FormMutationDefinition` and `FormMutationSchema`. `AllowAction`,
`GuardedActionHandler` and `ActionNotAllowedError` are now `AllowMutation`,
`GuardedMutationHandler` and `MutationNotAllowedError`, and the error keeps its message. The types
queries and mutations share, `ActionSchema`, `ActionContext`, `ActionHandler` and `ActionValue`,
are now `DefinitionSchema`, `DefinitionContext`, `DefinitionHandler` and `DefinitionValue`.
`ActionResult`, `ActionError`, `ActionIssue` and `toActionError` are now `FormMutationResult`,
`FormMutationError`, `SchemaIssue` and `toFormMutationError`, and `FieldValidationError`'s
`toActionError()` is now `toFormMutationError()`. `definition.kind` is `"mutation"` or
`"formMutation"` instead of `"action"` or `"formAction"`. Keep mutations in a `mutations.ts`, and
export the ones the browser calls again from a `"use server"` `actions.ts`, as the querying guide
shows.
