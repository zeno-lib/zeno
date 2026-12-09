import type { DateValueType } from "./date-value"
import { parseDateValue, toDateValue } from "./date-value"
import type { FieldControlProps } from "./use-field-control"

/** A change as an input reports it: `onChange({ target: { value } })`. */
type InputChange = { target: { value: unknown } }

/**
 * `ControlField`'s props for an input that reports a change as
 * `onChange({ target: { value } })`, as a native input does, and types its
 * own `value`. The field's empty value goes to the input as `undefined`, and
 * `value` is typed `never` so that any such input accepts it.
 *
 * ```tsx
 * <ControlField
 *   label="Country"
 *   name="country"
 *   render={(control) => <CountryInput {...inputControlProps(control)} />}
 * />
 * ```
 */
function inputControlProps<TValue>(control: FieldControlProps<TValue>) {
  return {
    "aria-describedby": control["aria-describedby"],
    "aria-invalid": control["aria-invalid"],
    "aria-labelledby": control["aria-labelledby"],
    "aria-required": control["aria-required"],
    disabled: control.disabled,
    id: control.id,
    name: control.name,
    onBlur: control.onBlur,
    onChange: (event: InputChange) =>
      control.onChange(event.target.value as TValue),
    value: (control.value ?? undefined) as never,
  }
}

/**
 * `inputControlProps` for a date input that reports the picked day as a
 * `Date` or a timestamp string (its local midnight, through `toISOString()`)
 * and reads its `value` through `new Date(value)`. Taken as is, a
 * `YYYY-MM-DD` field would store the day before east of UTC, and show the
 * day before west of it. This stores the picked day as `valueType` says, as
 * `DatePickerField` does, and gives the input that day's local midnight. It
 * reads no number: epoch milliseconds could be the day's local or UTC midnight
 * (as `valueAsNumber` gives), which are different days on one side of UTC.
 *
 * ```tsx
 * <ControlField
 *   label="Due date"
 *   name="dueDate"
 *   render={(control) => (
 *     <DateInput {...dateInputControlProps(control, "iso-date")} />
 *   )}
 * />
 * ```
 */
function dateInputControlProps<TValue extends Date | string | null | undefined>(
  control: FieldControlProps<TValue>,
  valueType: DateValueType
) {
  return {
    ...inputControlProps(control),
    onChange: (event: InputChange) => {
      const date = parseDateValue(event.target.value)
      // An unreadable or cleared day stores the field's empty value.
      control.onChange(
        (date ? toDateValue(date, valueType) : undefined) as TValue
      )
    },
    value: parseDateValue(control.value) as never,
  }
}

export { dateInputControlProps, inputControlProps }
