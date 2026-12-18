import type { AnyFormApi } from "@tanstack/react-form"
import { applyValidationError } from "./apply-validation-error"
import type {
  FormMutationError,
  FormMutationResult,
  SchemaIssue,
} from "./form-mutation-result"
import { toFormMutationError } from "./form-mutation-result"
import { pickSchemaShape } from "./schema-defaults"
import { ValidationError } from "./validation-error"
import { getFormSchema } from "./validation-modes"

// Write a form mutation's failure onto the form. Field messages go through
// `applyValidationError`, so they live in `errorMap.onChange` and clear the
// moment the user edits that field (other fields keep theirs). A message
// keyed by a name no mounted field registered would be invisible yet still
// mark the form invalid, so it is folded into the form-level message instead,
// next to `formErrors` (one message per line).
//
// Why not `setErrorMap({ onServer: { form, fields } })`: the default
// `blur-then-change` logic never clears `onServer` on an edit, only on the
// next submit, and TanStack's `defaultValidationLogic` clears every field's
// `onServer` error on any single edit. Neither matches "clears when this field
// changes".
function applyFormMutationError(
  formApi: FormApiLike,
  error: FormMutationError
): void {
  const fields: Record<string, readonly string[]> = {}
  const formErrors = [...error.formErrors]
  const fieldInfo = formApi.fieldInfo as Record<
    string,
    { instance?: unknown } | undefined
  >
  for (const [name, messages] of Object.entries(error.fieldErrors)) {
    if (messages.length === 0) {
      continue
    }
    if (fieldInfo[name]?.instance) {
      fields[name] = messages
    } else {
      formErrors.push(...messages)
    }
  }
  applyValidationError(
    formApi as AnyFormApi,
    new ValidationError(
      fields,
      formErrors.length > 0 ? { formError: formErrors.join("\n") } : {}
    )
  )
}

type SchemaResult<TOutput> =
  | { readonly value: TOutput; readonly issues?: undefined }
  | { readonly issues: readonly SchemaIssue[] }

// The Standard Schema slice `submitAction` reads: `validate` (never throws)
// and the output type. Zod 4, Valibot and ArkType schemas all fit.
type SubmitActionSchema<TOutput> = {
  readonly "~standard": {
    readonly validate: (
      value: unknown
    ) => SchemaResult<TOutput> | Promise<SchemaResult<TOutput>>
    readonly types?:
      | { readonly input: unknown; readonly output: TOutput }
      | undefined
  }
}

// The members of a form API the helpers touch. Typed as a slice rather than
// `AnyFormApi` so a concrete `FormApi<Values, …, never>` (what `onSubmit`
// receives) is assignable without a cast.
type FormApiLike = Pick<
  AnyFormApi,
  | "fieldInfo"
  | "getFieldMeta"
  | "getFieldValue"
  | "setErrorMap"
  | "setFieldMeta"
  | "store"
>

type SubmitProps<TValues> = {
  readonly value: TValues
  readonly formApi: FormApiLike & {
    reset: (values?: TValues, opts?: { keepDefaultValues?: boolean }) => void
  }
}

type Action<TInput, TData> = (
  input: TInput
) => Promise<FormMutationResult<TData>>

// `true` rebases the form on the returned data (only offered when the data
// has the form's shape), `"values"` on the values just submitted, and a
// function on whatever it maps the data to.
type ResetOption<TValues, TData> =
  | "values"
  | ((data: TData) => TValues)
  | ([TData] extends [TValues] ? true : never)

type SubmitActionOptions<TValues, TData> = {
  /**
   * After a successful action, `formApi.reset(...)` so the saved values
   * become the pristine baseline (clears `isDirty` and the unsaved-changes
   * warning). Off by default.
   */
  reset?: ResetOption<TValues, TData>
}

type SubmitActionSchemaOptions<TValues, TOutput, TData> = SubmitActionOptions<
  TValues,
  TData
> & {
  /**
   * Parsed on the client before the call: `onSubmit` receives the form's
   * input values, and the action gets the schema's output. A failure is
   * applied to the form and the action is never called. Replaces the form's
   * own `schema` for this call; pass one only when the action takes a
   * different schema than the form.
   */
  schema: SubmitActionSchema<TOutput>
}

/**
 * Call a server action from `onSubmit` and route its result back into the
 * form. Pass `onSubmit`'s own argument straight through:
 *
 * ```ts
 * onSubmit: (submit) => submitAction(submit, saveProfile, { reset: true })
 * ```
 *
 * The values are parsed with `options.schema`, else with the form's own
 * `useForm({ schema })`, and the action gets the schema's output. A form with
 * no schema (`useForm` without one, `useAppForm`) sends its values as they are.
 *
 * On `{ ok: false }` the field errors land on their fields (array paths like
 * `owners[0].percentage` included) and clear as each field is edited. On
 * `{ ok: true }` the form is optionally reset. Either way the result is
 * returned, so the caller can redirect or toast on `result.ok`. A thrown
 * error (network, auth, a bug) propagates unchanged.
 */
function submitAction<TValues, TOutput, TData>(
  props: SubmitProps<TValues>,
  action: Action<TOutput, TData>,
  options: SubmitActionSchemaOptions<TValues, TOutput, TData>
): Promise<FormMutationResult<TData>>
function submitAction<TValues, TData>(
  props: SubmitProps<TValues>,
  action: Action<NoInfer<TValues>, TData>,
  options?: SubmitActionOptions<TValues, TData>
): Promise<FormMutationResult<TData>>
async function submitAction(
  props: SubmitProps<unknown>,
  action: Action<unknown, unknown>,
  options: { reset?: unknown; schema?: SubmitActionSchema<unknown> } = {}
): Promise<FormMutationResult<unknown>> {
  const { formApi, value } = props
  // `useForm` types its schema as `StandardSchema<Values>`, so the output
  // still fits the `TValues` the action is typed against.
  const schema =
    options.schema ??
    (getFormSchema(formApi as AnyFormApi) as
      | SubmitActionSchema<unknown>
      | undefined)
  let input: unknown = value

  if (schema) {
    const parsed = await schema["~standard"].validate(value)
    if (parsed.issues) {
      const error = toFormMutationError(parsed.issues)
      applyFormMutationError(formApi, error)
      return { error, ok: false }
    }
    input = parsed.value
  }

  const result = await action(input)
  if (!result.ok) {
    applyFormMutationError(formApi, result.error)
    return result
  }

  const { reset } = options
  if (reset === true) {
    formApi.reset(toFormValues(formApi, result.data))
  } else if (reset === "values") {
    formApi.reset(value)
  } else if (typeof reset === "function") {
    formApi.reset(
      toFormValues(formApi, (reset as (data: unknown) => unknown)(result.data))
    )
  }
  return result
}

// What the action returned, kept to the keys the form's own schema describes
// (not `options.schema`, which is the action's), so a saved record's `id` or
// `updatedAt` doesn't become a form value that a `.strict()` schema rejects on
// the next submit. The submitted values need none of this: they already have
// the form's shape.
function toFormValues(formApi: FormApiLike, data: unknown): unknown {
  const schema = getFormSchema(formApi as AnyFormApi)
  return schema
    ? pickSchemaShape(schema as Parameters<typeof pickSchemaShape>[0], data)
    : data
}

export type { FormApiLike, SubmitActionOptions, SubmitActionSchema }
export { applyFormMutationError, submitAction }
