"use client"

import { describedBy } from "@zeno-lib/forms/lib/aria"
import { useFieldContext } from "@zeno-lib/forms/lib/contexts"
import { useIsFormDisabled } from "@zeno-lib/forms/lib/form-disabled"
import {
  useHideFieldErrors,
  useIsFieldRequired,
  useIsFieldRequiredBySchema,
  useIsInvalid,
} from "@zeno-lib/forms/lib/use-is-invalid"
import type { ComponentProps, ReactNode } from "react"
import { useId } from "react"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { cn } from "@/lib/utils"
import { RequiredIndicator } from "../lib/required-indicator"

type RadioGroupFieldProps = Omit<
  ComponentProps<typeof RadioGroup>,
  "name" | "onValueChange" | "value"
> & {
  description?: ReactNode
  label?: ReactNode
  /**
   * Mark the field required, or not, over the schema. Drives the `*` and
   * `aria-required`.
   */
  required?: boolean
}

function RadioGroupField({
  children,
  description,
  disabled,
  label,
  required,
  ...props
}: RadioGroupFieldProps) {
  const field = useFieldContext()
  const isDisabled = useIsFormDisabled(field.form) || Boolean(disabled)
  const id = useId()
  const errorId = `${id}-error`
  const descriptionId = `${id}-description`
  // A `role="radiogroup"` isn't named by a `<label>`; `aria-labelledby` names it.
  const labelId = label ? `${id}-label` : undefined
  const isInvalid = useIsInvalid(field)
  const hideErrors = useHideFieldErrors(field)
  const showError = isInvalid && !hideErrors
  const schemaRequired = useIsFieldRequired(field)
  const isRequired = required ?? schemaRequired
  const schemaRequiresValue = useIsFieldRequiredBySchema(field)
  const requiresValue = required ?? schemaRequiresValue

  return (
    <Field
      data-disabled={isDisabled || undefined}
      data-field={field.name}
      data-invalid={isInvalid}
    >
      {label && (
        <FieldLabel id={labelId}>
          {label}
          {isRequired && <RequiredIndicator />}
        </FieldLabel>
      )}
      <RadioGroup
        aria-describedby={describedBy(
          [description, descriptionId],
          [showError, errorId]
        )}
        aria-invalid={isInvalid || undefined}
        aria-labelledby={labelId}
        aria-required={requiresValue || undefined}
        disabled={isDisabled}
        name={field.name}
        onValueChange={(value) => field.handleChange(value)}
        value={field.state.value ?? null}
        {...props}
      >
        {children}
      </RadioGroup>
      {description && (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      )}
      {showError && (
        <FieldError errors={field.state.meta.errors} id={errorId} />
      )}
    </Field>
  )
}

type RadioGroupFieldItemProps = Omit<
  ComponentProps<typeof RadioGroupItem>,
  "id"
> & {
  children?: ReactNode
  labelClassName?: string
}

function RadioGroupFieldItem({
  children,
  className,
  labelClassName,
  ...props
}: RadioGroupFieldItemProps) {
  const id = useId()
  return (
    <label
      className={cn("flex items-center gap-2 text-sm", labelClassName)}
      htmlFor={id}
    >
      <RadioGroupItem className={className} id={id} {...props} />
      {children}
    </label>
  )
}

export { RadioGroupField, RadioGroupFieldItem }
