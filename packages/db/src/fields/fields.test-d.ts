import { expectTypeOf, test } from "vitest"
import { z } from "zod"
import { requestDb } from "../fixtures.test-utils.ts"
import type {
  DefinedFieldsQuery,
  DefinedPagedFieldsQuery,
  FieldPath,
  ListSelection,
  Page,
  QueryOptions,
  RequestContext,
  RunRecord,
} from "../next.ts"
import { list, record } from "../next.ts"

const { defineQuery } = requestDb

// `.describe()` keeps a list a list.
const Property = z.object({
  address: z.string(),
  createdAt: z.iso.datetime(),
  debts: list({ id: z.number(), lender: z.string() }).describe("Its debts"),
  id: z.number(),
  investor: record({ id: z.number(), name: z.string() }),
})
type Shape = typeof Property.shape

type Debt = { id: number; lender: string }
type Investor = { id: number; name: string }
// What an output may hold when TypeScript can't tell the fields asked for.
type AnyOutput = {
  address?: string
  createdAt?: Date
  debts?: Page<{ id: number; lender?: string }>
  id: number
  investor?: { id: number; name?: string } | null
}

const propertyOptions = {
  description: "Read a property.",
  name: "get_property",
  schema: z.object({ id: z.number() }),
}

const getProperty = defineQuery({
  ...propertyOptions,
  defaultFields: ["address"],
  outputSchema: Property.nullable(),
  run: (_db, { fields: asked, id }) => {
    expectTypeOf(id).toEqualTypeOf<number>()
    expectTypeOf(asked.has)
      .parameter(0)
      .toEqualTypeOf<
        | "address"
        | "createdAt"
        | "debts"
        | "debts.lender"
        | "investor"
        | "investor.name"
      >()
    expectTypeOf(asked.list("debts")).toEqualTypeOf<
      ListSelection<{ id: z.ZodNumber; lender: z.ZodString }> | undefined
    >()
    expectTypeOf(asked.columns({ address: "street" })).toEqualTypeOf<
      { readonly id: true } & { readonly street: true }
    >()
    // @ts-expect-error: address is no list
    asked.list("address")
    // A `Date` may stand where a string goes: a tool output is JSON.
    return id === 0 ? null : { address: "", createdAt: new Date(0), id }
  },
})

test("the outputSchema is the full output, with each list as a page", () => {
  expectTypeOf<z.infer<typeof Property>>().toEqualTypeOf<{
    address: string
    createdAt: string
    debts: { hasMore: boolean; items: Debt[]; total: number }
    id: number
    investor: Investor | null
  }>()
})

test("a query answers its id and the fields asked for, its defaults without fields", () => {
  expectTypeOf(getProperty({ id: 1 })).resolves.toEqualTypeOf<{
    address: string
    id: number
  } | null>()
  expectTypeOf(
    getProperty({ fields: ["debts.lender", "investor"], id: 1 })
  ).resolves.toEqualTypeOf<{
    debts: Page<Debt>
    id: number
    investor: Investor | null
  } | null>()
  // A field has `run`'s type for it, or its schema's where `run`'s has none.
  expectTypeOf(getProperty({ fields: "all", id: 1 })).resolves.toEqualTypeOf<{
    address: string
    createdAt: Date
    debts: Page<Debt>
    id: number
    investor: Investor | null
  } | null>()
  expectTypeOf(
    getProperty({ fields: ["investor.name"], id: 1, rows: "all" })
  ).resolves.toEqualTypeOf<{ id: number; investor: Investor | null } | null>()

  // @ts-expect-error: the query has no field rate
  getProperty({ fields: ["rate"], id: 1 })
  // @ts-expect-error: ids always come back, so no path names one
  getProperty({ fields: ["debts.id"], id: 1 })
})

test("each value fields may hold gives its own output", () => {
  const expanded = Math.random() > 0.5
  expectTypeOf(
    getProperty({ fields: expanded ? ["debts.lender"] : undefined, id: 1 })
  ).resolves.toEqualTypeOf<
    { debts: Page<Debt>; id: number } | { address: string; id: number } | null
  >()

  // A list whose length TypeScript doesn't know may hold any path, or none.
  const asked: FieldPath<Shape>[] = ["address"]
  expectTypeOf(
    getProperty({ fields: asked, id: 1 })
  ).resolves.toEqualTypeOf<AnyOutput | null>()
  const addressOrNone: "address"[] = []
  expectTypeOf(
    getProperty({ fields: addressOrNone, id: 1 })
  ).resolves.toEqualTypeOf<{ address?: string; id: number } | null>()
  // So may a tool's call.
  expectTypeOf(
    getProperty.definition.invoke
  ).returns.resolves.toEqualTypeOf<AnyOutput | null>()

  // An item that may be one path or another makes no field sure.
  const either = getProperty({
    fields: ["address", expanded ? "createdAt" : "investor"],
    id: 1,
  })
  expectTypeOf<{ address: string; id: number }>().toExtend<
    NonNullable<Awaited<typeof either>>
  >()
})

test("run must resolve to the fields as JSON, and defaultFields must be paths", () => {
  type Loaded = RunRecord<Shape>

  expectTypeOf<{ createdAt: Date; id: number }>().toExtend<Loaded>()
  expectTypeOf<{ address: number; id: number }>().not.toExtend<Loaded>()
  expectTypeOf<{ debts: Debt[]; id: number }>().not.toExtend<Loaded>()
  expectTypeOf<{ address: string }>().not.toExtend<Loaded>()

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Property,
    // @ts-expect-error: run resolves to a number for address
    run: () => ({ address: 5, id: 1 }),
  })
  defineQuery({
    ...propertyOptions,
    // @ts-expect-error: the query has no field rate
    defaultFields: ["rate"],
    outputSchema: Property,
    run: () => ({ id: 1 }),
  })
})

test("a field typed z.ZodType<Author, Author> checks run, and types the output", () => {
  const Author: z.ZodType<{ name: string }, { name: string }> = z.object({
    name: z.string(),
  })
  const Annotated = z.object({
    author: Author,
    id: z.number(),
    notes: list({ author: Author, id: z.number() }),
  })

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Annotated,
    // @ts-expect-error: a number is no author
    run: () => ({ author: 42, id: 1 }),
  })
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Annotated,
    // @ts-expect-error: nor is it in a list
    run: () => ({ id: 1, notes: { items: [{ author: 42, id: 1 }], total: 1 } }),
  })
  // Where `run`'s type has no such field, the field's schema gives the type.
  const getAnnotated = defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Annotated,
    run: () => ({ id: 1 }),
  })
  expectTypeOf(
    getAnnotated({ fields: ["author"], id: 1 })
  ).resolves.toEqualTypeOf<{ author: { name: string }; id: number }>()
})

test("only a query whose outputSchema is .nullable() answers null", () => {
  const getSure = defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Property,
    run: (_db, { id }) => ({ id }),
  })
  expectTypeOf(getSure({ id: 1 })).resolves.toEqualTypeOf<{ id: number }>()

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Property,
    // @ts-expect-error: the outputSchema is not .nullable()
    run: () => null,
  })
})

test("a query with defaultFields picks from a Zod object with an id", () => {
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    // @ts-expect-error: a string has no fields
    outputSchema: z.string(),
    run: () => "",
  })
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    // @ts-expect-error: ids always come back
    outputSchema: z.object({ name: z.string() }),
    run: () => ({ name: "" }),
  })
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    // @ts-expect-error: a paged query's item is never null
    outputSchema: Property.nullable(),
    paged: true,
    run: () => ({ hasMore: false, items: [], total: 0 }),
    schema: z.object({}),
  })
  // @ts-expect-error: no outputSchema to pick from
  defineQuery({ ...propertyOptions, defaultFields: [], run: () => ({ id: 1 }) })
})

test("a query with defaultFields needs a Zod object schema without fields and rows, since defineQuery adds them", () => {
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Property,
    run: () => ({ id: 1 }),
    // @ts-expect-error: a union is no Zod object
    schema: z.union([
      z.object({ id: z.number() }),
      z.object({ slug: z.string() }),
    ]),
  })
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: Property,
    run: () => ({ id: 1 }),
    // @ts-expect-error: `rows` is the export's own
    schema: z.object({ id: z.number(), rows: z.string() }),
  })
})

test("a paged query answers a page of the records asked for", () => {
  const listProperties = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: Property,
    paged: true,
    run: (_db, { limit, offset }) => {
      expectTypeOf(limit).toEqualTypeOf<number>()
      return { hasMore: false, items: [{ address: "", id: offset }], total: 1 }
    },
    schema: z.object({}),
  })

  expectTypeOf(listProperties({})).resolves.toEqualTypeOf<
    Page<{ address: string; id: number }>
  >()
  expectTypeOf(
    listProperties({ fields: ["createdAt"], limit: 5 })
  ).resolves.toEqualTypeOf<Page<{ createdAt: string; id: number }>>()
  expectTypeOf(listProperties.definition.paged.maxLimit).toEqualTypeOf<number>()
  // @ts-expect-error: every row is for a form that edits one record
  listProperties({ rows: "all" })
})

test("defineQuery's object form returns a DefinedFieldsQuery for a query with defaultFields, and a DefinedPagedFieldsQuery for a paged one", () => {
  const getAddress = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: Property,
    run: (_db, { id }) => ({ address: "", id }),
  })
  const listAddresses = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: Property,
    paged: true,
    run: (_db, { id, limit }) => ({
      hasMore: limit > 1,
      items: [{ address: "", id }],
      total: limit,
    }),
  })

  expectTypeOf(getAddress).toEqualTypeOf<
    DefinedFieldsQuery<
      RequestContext,
      { id: number },
      { id: number },
      { address: string; id: number },
      Shape,
      "address"
    >
  >()
  expectTypeOf(listAddresses).toEqualTypeOf<
    DefinedPagedFieldsQuery<
      RequestContext,
      { id: number },
      { id: number },
      {
        hasMore: boolean
        items: { address: string; id: number }[]
        total: number
      },
      Shape,
      "address"
    >
  >()
})

test("a helper that spreads the options of a query with defaultFields type-checks, paged or not", () => {
  const withAudit = <TInput, TParsedInput>(
    options: QueryOptions<
      RequestContext,
      TInput,
      TParsedInput,
      RunRecord<Shape>,
      typeof Property,
      undefined,
      readonly ["address"]
    >
  ) =>
    defineQuery({ ...options, description: `${options.description} Audited.` })
  const withPagedAudit = <TInput, TParsedInput>(
    options: QueryOptions<
      RequestContext,
      TInput,
      TParsedInput,
      Page<RunRecord<Shape>>,
      typeof Property,
      true,
      readonly ["address"]
    >
  ) =>
    defineQuery({ ...options, description: `${options.description} Audited.` })
  const getAddress = withAudit({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: Property,
    run: (_db, { id }) => ({ address: "", id }),
  })
  const listAddresses = withPagedAudit({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: Property,
    paged: true,
    run: (_db, { id, limit }) => ({
      hasMore: false,
      items: [{ address: "", id }],
      total: limit,
    }),
  })

  expectTypeOf(getAddress).toBeCallableWith({ fields: ["createdAt"], id: 1 })
  expectTypeOf(listAddresses).toBeCallableWith({ id: 1, limit: 5 })
})
