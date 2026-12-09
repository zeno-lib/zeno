"use client"

import type { ComponentProps, ReactNode } from "react"
import { cn } from "@/lib/utils"
import { RadioGroupField, RadioGroupFieldItem } from "./radio-group-field"

type YesNoFieldProps = Omit<
  ComponentProps<typeof RadioGroupField>,
  "children"
> & {
  /** The label of the radio that stores `false`. */
  noLabel?: ReactNode
  /** The label of the radio that stores `true`. */
  yesLabel?: ReactNode
}

/**
 * A boolean as two radios side by side, "Yes" (`true`) then "No" (`false`).
 * Nothing picked is the field's value as is, so a required yes or no has no
 * default. Set the labels for your app's language once, in `defaultProps`.
 */
function YesNoField({
  className,
  noLabel = "No",
  yesLabel = "Yes",
  ...props
}: YesNoFieldProps) {
  return (
    <RadioGroupField
      className={cn("flex flex-row gap-4", className)}
      {...props}
    >
      <RadioGroupFieldItem value={true}>{yesLabel}</RadioGroupFieldItem>
      <RadioGroupFieldItem value={false}>{noLabel}</RadioGroupFieldItem>
    </RadioGroupField>
  )
}

export { YesNoField }
