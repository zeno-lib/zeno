---
"@zeno-lib/forms": minor
---

Bind inputs that report `onChange({ target: { value } })`, and add a yes or no field.

- `YesNoField` joins the `create-form` registry field kit: a boolean as two radios, "Yes" (`true`) and "No" (`false`). `yesLabel` and `noLabel` change the labels; set them for your app's language in `defaultProps`. Re-add the `create-form` item with the shadcn CLI to get it, and carry your `defaultProps` over.
- `inputControlProps(control)` from `@zeno-lib/forms/lib/control-props` maps `ControlField`'s props for an input that reports its value as a native input does, through `onChange({ target: { value } })`, and types its own `value`.
- `dateInputControlProps(control, valueType)` does the same for a date input that reports the picked day's local midnight as a timestamp and reads its value through `new Date(value)`. It stores the picked day as `valueType` says (`"date"`, `"iso-date"` or `"iso-datetime"`, as `DatePickerField` takes), so a `YYYY-MM-DD` field no longer stores or shows the day before east or west of UTC.
