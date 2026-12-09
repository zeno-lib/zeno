import { afterEach, describe, expect, test, vi } from "vitest"
import { dateInputControlProps, inputControlProps } from "./control-props"
import type { FieldControlProps } from "./use-field-control"

const control = (value: string | null) =>
  ({
    "aria-describedby": undefined,
    "aria-invalid": undefined,
    "aria-labelledby": undefined,
    "aria-required": undefined,
    disabled: undefined,
    id: "dueDate",
    name: "dueDate",
    onBlur: vi.fn(),
    onChange: vi.fn(),
    value,
  }) satisfies FieldControlProps<string | null>

// A date input reports a picked day as its local midnight, through `toISOString()`.
const picked = (year: number, month: number, day: number) => ({
  target: { value: new Date(year, month - 1, day).toISOString() },
})

describe("dateInputControlProps", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  // East of UTC, the picked day's midnight is the day before in UTC; west of
  // it, `new Date("YYYY-MM-DD")` is the day before in local time.
  for (const zone of ["Europe/Zurich", "America/New_York"]) {
    test(`stores the day picked in ${zone} as YYYY-MM-DD`, () => {
      vi.stubEnv("TZ", zone)
      const field = control(null)

      dateInputControlProps(field, "iso-date").onChange(picked(2026, 10, 16))

      expect(field.onChange).toHaveBeenCalledWith("2026-10-16")
    })

    test(`shows the stored day in ${zone}`, () => {
      vi.stubEnv("TZ", zone)
      const { value } = dateInputControlProps(control("2026-10-16"), "iso-date")

      // The input reads its value through `new Date(value)`.
      expect(new Date(value).getDate()).toBe(16)
    })
  }

  test("stores a cleared date as empty, not as an invalid day", () => {
    const field = control("2026-10-16")

    dateInputControlProps(field, "iso-date").onChange({ target: { value: "" } })

    expect(field.onChange).toHaveBeenCalledWith(undefined)
  })
})

describe("inputControlProps", () => {
  // The label's `*` is `aria-hidden`, so this is all a screen reader hears.
  test("marks a required field required", () => {
    const field = { ...control(null), "aria-required": true as const }

    expect(inputControlProps(field)["aria-required"]).toBe(true)
  })
})
