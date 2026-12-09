import { cleanup, render, screen } from "@zeno-lib/test/testing-library"
import userEvent from "@zeno-lib/test/user-event"
import { afterEach, expect, test, vi } from "vitest"
import { Form, FormProvider, useForm } from "./create-form"

afterEach(() => {
  cleanup()
})

function Harness({ onSubmit }: { onSubmit: (values: unknown) => void }) {
  const form = useForm({
    defaultValues: { isActive: false as boolean | null },
    onSubmit: ({ value }) => onSubmit(value),
  })
  const { SubmitButton, YesNoField } = form
  return (
    <FormProvider form={form}>
      <Form>
        <YesNoField label="Active" name="isActive" />
        <SubmitButton>Save</SubmitButton>
      </Form>
    </FormProvider>
  )
}

// `false` is a picked answer, not an empty one.
test("shows a stored `false` as No, and stores a boolean, not a string", async () => {
  const onSubmit = vi.fn()
  render(<Harness onSubmit={onSubmit} />)

  expect(
    screen.getByRole("radio", { name: "No" }).getAttribute("aria-checked")
  ).toBe("true")

  await userEvent.click(screen.getByRole("radio", { name: "Yes" }))
  await userEvent.click(screen.getByRole("button", { name: "Save" }))

  expect(onSubmit).toHaveBeenCalledWith({ isActive: true })
})

// A screen reader announces the question, not just "Yes, radio, 1 of 2".
test("names the radio group by its label", () => {
  render(<Harness onSubmit={vi.fn()} />)

  expect(screen.getByRole("radiogroup", { name: "Active" })).toBeTruthy()
})
