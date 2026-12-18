import { cleanup, render, screen } from "@zeno-lib/test/testing-library"
import userEvent from "@zeno-lib/test/user-event"
import { useState } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"
import { Form, FormProvider, useForm } from "./create-form"
import type { FormMutationResult } from "./lib/form-mutation-result"
import { submitAction } from "./lib/submit-action"
import { ValidationError } from "./lib/validation-error"
import type { ValidationMode } from "./lib/validation-modes"

afterEach(() => {
  cleanup()
})

const SUBMIT = { name: "Submit" }
const EMAIL_LABEL = /Email/u
const NAME_LABEL = /Name/u
const OWNER_1_SHARE_LABEL = /^Owner 1 share/u
const OWNER_2_SHARE_LABEL = /^Owner 2 share/u

function failure(
  fieldErrors: Record<string, string[]>,
  formErrors: string[] = []
): FormMutationResult<never> {
  return { error: { fieldErrors, formErrors }, ok: false }
}

const profileSchema = z.object({
  email: z.email("Enter a valid email"),
  name: z.string().min(1, "Required"),
})
type Profile = z.infer<typeof profileSchema>

function ProfileForm({
  action,
  formRef,
  validators,
}: {
  action: (input: Profile) => Promise<FormMutationResult<unknown>>
  formRef?: { current: unknown }
  validators?: ValidationMode
}) {
  const form = useForm({
    defaultValues: { email: "ada@example.com", name: "Ada" },
    onSubmit: (submit) => submitAction(submit, action),
    schema: profileSchema,
    ...(validators ? { validators } : {}),
  })
  if (formRef) {
    formRef.current = form
  }
  const { EmailField, InputField, SubmitButton } = form
  return (
    <FormProvider form={form}>
      <Form>
        <InputField label="Name" name="name" />
        <EmailField label="Email" name="email" />
        <SubmitButton>Submit</SubmitButton>
      </Form>
    </FormProvider>
  )
}

describe("submitAction — field errors from the action", () => {
  const modes: ValidationMode[] = [
    "blur-then-change",
    "change",
    "blur",
    "submit",
  ]

  for (const mode of modes) {
    test(`${mode}: an error lands on its field and clears when that field is edited, not another`, async () => {
      const user = userEvent.setup()
      const action = vi.fn(() =>
        Promise.resolve(
          failure({ email: ["Already taken"], name: ["Name is reserved"] })
        )
      )
      render(<ProfileForm action={action} validators={mode} />)

      await user.click(screen.getByRole("button", SUBMIT))

      expect(await screen.findByText("Already taken")).not.toBeNull()
      expect(screen.getByText("Name is reserved")).not.toBeNull()

      // Editing the email clears only the email's server message.
      await user.type(screen.getByLabelText(EMAIL_LABEL), "m")
      expect(screen.queryByText("Already taken")).toBeNull()
      expect(screen.getByText("Name is reserved")).not.toBeNull()

      await user.type(screen.getByLabelText(NAME_LABEL), "x")
      expect(screen.queryByText("Name is reserved")).toBeNull()
    })
  }

  test("a field with a server error blocks resubmission until it is edited", async () => {
    const user = userEvent.setup()
    const action = vi
      .fn<(input: Profile) => Promise<FormMutationResult<unknown>>>()
      .mockResolvedValueOnce(failure({ email: ["Already taken"] }))
      .mockResolvedValue({ data: null, ok: true })
    render(<ProfileForm action={action} />)

    await user.click(screen.getByRole("button", SUBMIT))
    await screen.findByText("Already taken")
    await user.click(screen.getByRole("button", SUBMIT))
    expect(action).toHaveBeenCalledTimes(1)

    await user.type(screen.getByLabelText(EMAIL_LABEL), "m")
    await user.click(screen.getByRole("button", SUBMIT))
    expect(action).toHaveBeenCalledTimes(2)
  })

  test("array-index paths reach the field registered under that name", async () => {
    const user = userEvent.setup()
    const schema = z.object({
      owners: z.array(z.object({ name: z.string(), percentage: z.string() })),
    })
    function Harness() {
      const form = useForm({
        defaultValues: {
          owners: [
            { name: "Ada", percentage: "60" },
            { name: "Grace", percentage: "40" },
          ],
        },
        onSubmit: (submit) =>
          submitAction(submit, () =>
            Promise.resolve(
              failure({
                "owners[1].percentage": ["Exceeds the remaining share"],
              })
            )
          ),
        schema,
      })
      const { InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Owner 1 share" name="owners[0].percentage" />
            <InputField label="Owner 2 share" name="owners[1].percentage" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    const message = await screen.findByText("Exceeds the remaining share")
    const second = screen.getByLabelText(OWNER_2_SHARE_LABEL)
    expect(second.getAttribute("aria-invalid")).toBe("true")
    expect(
      screen.getByLabelText(OWNER_1_SHARE_LABEL).getAttribute("aria-invalid")
    ).not.toBe("true")
    expect(message).not.toBeNull()
  })

  test("form errors and messages for unmounted names become the form-level error", async () => {
    const user = userEvent.setup()
    const formRef: { current: unknown } = { current: undefined }
    const action = () =>
      Promise.resolve(
        failure({ "owners[3].name": ["Unknown owner"] }, ["Record is locked"])
      )
    render(<ProfileForm action={action} formRef={formRef} />)

    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() => {
      const form = formRef.current as { state: { errorMap: unknown } }
      expect(form.state.errorMap).toMatchObject({
        onSubmit: "Record is locked\nUnknown owner",
      })
    })
    const form = formRef.current as {
      state: { fieldMeta: Record<string, unknown> }
    }
    expect(form.state.fieldMeta["owners[3].name"]).toBeUndefined()
  })

  test("a ValidationError thrown from onSubmit also clears when its field is edited", async () => {
    const user = userEvent.setup()
    function Harness() {
      const form = useForm({
        defaultValues: { email: "ada@example.com", name: "Ada" },
        onSubmit: () => {
          throw new ValidationError({ email: "Taken on the server" })
        },
        schema: profileSchema,
      })
      const { EmailField, InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Name" name="name" />
            <EmailField label="Email" name="email" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))
    expect(await screen.findByText("Taken on the server")).not.toBeNull()

    await user.type(screen.getByLabelText(NAME_LABEL), "x")
    expect(screen.getByText("Taken on the server")).not.toBeNull()

    await user.type(screen.getByLabelText(EMAIL_LABEL), "m")
    expect(screen.queryByText("Taken on the server")).toBeNull()
  })

  test("several messages for one field all render", async () => {
    const user = userEvent.setup()
    const action = () =>
      Promise.resolve(
        failure({ email: ["Already taken", "Domain is blocked"] })
      )
    render(<ProfileForm action={action} />)

    await user.click(screen.getByRole("button", SUBMIT))

    expect(await screen.findByText("Already taken")).not.toBeNull()
    expect(screen.getByText("Domain is blocked")).not.toBeNull()
  })

  test("a thrown action error propagates and applies nothing", async () => {
    const boom = new Error("network down")
    const run = submitAction(
      {
        formApi: {} as never,
        value: { email: "a@b.co", name: "A" },
      },
      () => Promise.reject(boom)
    )
    await expect(run).rejects.toBe(boom)
  })
})

describe("submitAction — schema", () => {
  test("parses with the form's own schema, and reset: true rebases on what the action saved", async () => {
    const user = userEvent.setup()
    const schema = z.object({ age: z.coerce.number(), name: z.string().trim() })
    type Values = z.input<typeof schema>
    const action = vi.fn((input: Values) =>
      Promise.resolve<FormMutationResult<Values>>({ data: input, ok: true })
    )
    const formRef: { current: unknown } = { current: undefined }
    function Harness() {
      const form = useForm({
        defaultValues: { age: "42", name: " Ada " },
        onSubmit: (submit) => submitAction(submit, action, { reset: true }),
        schema,
      })
      formRef.current = form
      const { InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Name" name="name" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() =>
      expect(action).toHaveBeenCalledWith({ age: 42, name: "Ada" })
    )
    const form = formRef.current as {
      state: { isDefaultValue: boolean; values: Values }
    }
    await vi.waitFor(() =>
      expect(form.state.values).toEqual({ age: 42, name: "Ada" })
    )
    expect(form.state.isDefaultValue).toBe(true)
  })

  test("an explicit schema wins over the form's", async () => {
    const user = userEvent.setup()
    const action = vi.fn((_input: { name: string }) =>
      Promise.resolve<FormMutationResult<null>>({ data: null, ok: true })
    )
    const actionSchema = z.object({ name: z.string().toUpperCase() })
    function Harness() {
      const form = useForm({
        defaultValues: { name: " Ada " },
        onSubmit: (submit) =>
          submitAction(submit, action, { schema: actionSchema }),
        schema: z.object({ name: z.string().trim() }),
      })
      const { InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Name" name="name" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() =>
      expect(action).toHaveBeenCalledWith({ name: " ADA " })
    )
  })

  // A schema passed as a plain TanStack validator is not the form's schema:
  // the action gets the values as they are, as before.
  const trimmed = z.object({ name: z.string().trim() })

  test("useForm without a schema sends the values as they are", async () => {
    const user = userEvent.setup()
    const action = vi.fn((_input: { name: string }) =>
      Promise.resolve<FormMutationResult<null>>({ data: null, ok: true })
    )
    function Harness() {
      const form = useForm({
        defaultValues: { name: " Ada " },
        onSubmit: (submit) => submitAction(submit, action),
        validators: { onChange: trimmed },
      })
      return (
        <button onClick={() => form.handleSubmit()} type="button">
          Submit
        </button>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() =>
      expect(action).toHaveBeenCalledWith({ name: " Ada " })
    )
  })

  test("passes the schema output to the action, not the input values", async () => {
    const user = userEvent.setup()
    const schema = z.object({
      percentage: z.string().transform((value) => Number(value)),
    })
    const action = vi.fn((input: { percentage: number }) =>
      Promise.resolve<FormMutationResult<number>>({
        data: input.percentage,
        ok: true,
      })
    )
    function Harness() {
      const form = useForm({
        defaultValues: { percentage: "42" },
        onSubmit: (submit) => submitAction(submit, action, { schema }),
      })
      const { InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Share" name="percentage" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() =>
      expect(action).toHaveBeenCalledWith({ percentage: 42 })
    )
  })

  test("a client-side schema failure is applied and the action is not called", async () => {
    const user = userEvent.setup()
    const schema = z.object({ name: z.string().min(3, "At least 3") })
    const action = vi.fn(() =>
      Promise.resolve<FormMutationResult<null>>({ data: null, ok: true })
    )
    let result: FormMutationResult<null> | undefined
    function Harness() {
      const form = useForm({
        defaultValues: { name: "Al" },
        onSubmit: async (submit) => {
          result = await submitAction(submit, action, { schema })
        },
      })
      const { InputField, SubmitButton } = form
      return (
        <FormProvider form={form}>
          <Form>
            <InputField label="Name" name="name" />
            <SubmitButton>Submit</SubmitButton>
          </Form>
        </FormProvider>
      )
    }
    render(<Harness />)

    await user.click(screen.getByRole("button", SUBMIT))

    expect(await screen.findByText("At least 3")).not.toBeNull()
    expect(action).not.toHaveBeenCalled()
    expect(result).toEqual({
      error: { fieldErrors: { name: ["At least 3"] }, formErrors: [] },
      ok: false,
    })
  })
})

describe("submitAction — success", () => {
  type FormState = {
    state: {
      isDefaultValue: boolean
      isDirty: boolean
      values: Profile
    }
  }

  // The page re-reading the saved record, as `revalidatePath` does for a
  // server component: `defaultValues` follows what the action saved.
  function SavedForm({
    formRef,
    reset,
  }: {
    formRef: { current: unknown }
    reset?: "values" | true
  }) {
    const [saved, setSaved] = useState<Profile>({
      email: "ada@example.com",
      name: "Ada",
    })
    const save = (input: Profile) => {
      const record = { ...input, name: input.name.trim() }
      setSaved(record)
      return Promise.resolve<FormMutationResult<Profile>>({
        data: record,
        ok: true,
      })
    }
    const form = useForm({
      defaultValues: saved,
      onSubmit: (submit) => submitAction(submit, save, reset ? { reset } : {}),
      schema: profileSchema,
    })
    formRef.current = form
    const { EmailField, InputField, SubmitButton } = form
    return (
      <FormProvider form={form}>
        <Form>
          <InputField label="Name" name="name" />
          <EmailField label="Email" name="email" />
          <SubmitButton>Submit</SubmitButton>
        </Form>
      </FormProvider>
    )
  }

  test("returns the action's data", async () => {
    const result = await submitAction(
      { formApi: {} as never, value: { id: 1 } },
      (input: { id: number }) =>
        Promise.resolve<FormMutationResult<string>>({
          data: `saved ${input.id}`,
          ok: true,
        })
    )
    expect(result).toEqual({ data: "saved 1", ok: true })
  })

  test("without reset, the form stays dirty after the save", async () => {
    const user = userEvent.setup()
    const formRef: { current: unknown } = { current: undefined }
    render(<SavedForm formRef={formRef} />)

    await user.type(screen.getByLabelText(NAME_LABEL), " Lovelace ")
    await user.click(screen.getByRole("button", SUBMIT))

    const form = formRef.current as FormState
    await vi.waitFor(() => expect(form.state.isDefaultValue).toBe(false))
    expect(form.state.isDirty).toBe(true)
    expect(form.state.values.name).toBe("Ada Lovelace ")
  })

  test("reset: true rebases the form on the returned data", async () => {
    const user = userEvent.setup()
    const formRef: { current: unknown } = { current: undefined }
    render(<SavedForm formRef={formRef} reset />)

    await user.type(screen.getByLabelText(NAME_LABEL), " Lovelace ")
    await user.click(screen.getByRole("button", SUBMIT))

    await vi.waitFor(() =>
      expect((formRef.current as FormState).state.values.name).toBe(
        "Ada Lovelace"
      )
    )
    const form = formRef.current as FormState
    expect(form.state.isDefaultValue).toBe(true)
    expect(form.state.isDirty).toBe(false)
  })

  // An action that returns the saved row, with keys the form doesn't edit.
  type SavedProfile = Profile & { id: number; updatedAt: string }
  const resets = {
    "a reset function": (saved: SavedProfile): Profile => saved,
    "reset: true": true,
  } as const

  for (const [label, reset] of Object.entries(resets)) {
    test(`${label} rebases on the saved row's form keys only, so the next save passes a .strict() schema`, async () => {
      const user = userEvent.setup()
      const save = vi.fn((input: Profile) =>
        Promise.resolve<FormMutationResult<SavedProfile>>({
          data: { ...input, id: 7, updatedAt: "2026-01-01" },
          ok: true,
        })
      )
      function Harness() {
        const form = useForm({
          defaultValues: { email: "ada@example.com", name: "Ada" },
          onSubmit: (submit) => submitAction(submit, save, { reset }),
          schema: profileSchema.strict(),
        })
        const { SubmitButton } = form
        return (
          <FormProvider form={form}>
            <Form>
              <SubmitButton>Submit</SubmitButton>
            </Form>
          </FormProvider>
        )
      }
      render(<Harness />)

      await user.click(screen.getByRole("button", SUBMIT))
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1))
      await user.click(screen.getByRole("button", SUBMIT))

      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
      expect(save).toHaveBeenLastCalledWith({
        email: "ada@example.com",
        name: "Ada",
      })
    })
  }

  test('reset: "values" rebases the form on the submitted values', async () => {
    const user = userEvent.setup()
    const formRef: { current: unknown } = { current: undefined }
    render(<SavedForm formRef={formRef} reset="values" />)

    await user.type(screen.getByLabelText(NAME_LABEL), " Lovelace")
    await user.click(screen.getByRole("button", SUBMIT))

    const form = formRef.current as FormState
    await vi.waitFor(() => expect(form.state.isDirty).toBe(false))
    expect(form.state.values.name).toBe("Ada Lovelace")
    expect(form.state.isDefaultValue).toBe(true)
  })
})
