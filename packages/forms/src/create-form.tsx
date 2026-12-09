/* biome-ignore-all lint/performance/noBarrelFile: composition root for your form. */
"use client"

import { createZenoForm } from "@zeno-lib/forms"

import { CheckboxField } from "./fields/checkbox-field"
import { CheckboxGroupField } from "./fields/checkbox-group-field"
import { ComboboxField } from "./fields/combobox-field"
import { ControlField } from "./fields/control-field"
import { DatePickerField } from "./fields/date-picker-field"
import { EmailField } from "./fields/email-field"
import { FormError } from "./fields/form-error"
import { InputField } from "./fields/input-field"
import { MoneyField } from "./fields/money-field"
import { MultiSelectField } from "./fields/multi-select-field"
import { NumberField } from "./fields/number-field"
import { OtpField } from "./fields/otp-field"
import { PasswordField } from "./fields/password-field"
import { PercentageField } from "./fields/percentage-field"
import { RadioGroupField } from "./fields/radio-group-field"
import { ResetButton } from "./fields/reset-button"
import { SelectField } from "./fields/select-field"
import { SliderField } from "./fields/slider-field"
import { SubmitButton } from "./fields/submit-button"
import { SwitchField } from "./fields/switch-field"
import { TextAreaField } from "./fields/textarea-field"
import { YearField } from "./fields/year-field"
import { YesNoField } from "./fields/yes-no-field"

// Wire the dropped-in field components into the headless factory. Edit the
// field files under `./fields` freely — they use your own shadcn primitives.
const { useAppFields, useAppForm, useForm, withFieldGroup, withForm } =
  createZenoForm({
    // Your app's default props per component, e.g.
    // `MoneyField: { currency: "CHF", locale: "de-CH" }`. A prop passed at the
    // call site wins.
    defaultProps: {},
    fieldComponents: {
      CheckboxField,
      CheckboxGroupField,
      ComboboxField,
      ControlField,
      DatePickerField,
      EmailField,
      InputField,
      MoneyField,
      MultiSelectField,
      NumberField,
      OtpField,
      PasswordField,
      PercentageField,
      RadioGroupField,
      SelectField,
      SliderField,
      SwitchField,
      TextAreaField,
      YearField,
      YesNoField,
    },
    formComponents: {
      FormError,
      ResetButton,
      SubmitButton,
    },
  })

export * from "@zeno-lib/forms"
export { ValidationSpinner } from "./addons/validation-spinner"
export { FieldShell } from "./fields/field-shell"
export { RadioGroupFieldItem } from "./fields/radio-group-field"
export { useAppFields, useAppForm, useForm, withFieldGroup, withForm }
