import { expectTypeOf, test } from "vitest"
import { z } from "zod"
import { requestDb } from "../fixtures.test-utils.ts"
import type {
  DefinedFieldsQuery,
  DefinedPagedFieldsQuery,
  FieldPath,
  Page,
  QueryOptions,
  RequestContext,
  RunRecord,
} from "../next.ts"
import { list, record } from "../next.ts"

const { defineQuery } = requestDb

// `.describe()` keeps a list a list.
const propertySchema = z.object({
  address: z.string(),
  createdAt: z.iso.datetime(),
  debts: list({ id: z.number(), lender: z.string() }).describe("Its debts"),
  id: z.number(),
  investor: record({ id: z.number(), name: z.string() }),
})
type Shape = typeof propertySchema.shape

type Debt = { id: number; lender: string }
type Investor = { id: number; name: string }
// What an output may hold when TypeScript can't tell the fields asked for.
type AnyOutput = {
  address?: string
  createdAt?: Date
  debts?: { id: number; lender?: string }[]
  id: number
  investor?: { id: number; name?: string } | null
}
// What an agent gets: the same, with a list as a page of its first rows.
type AgentAnswer = {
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
  outputSchema: propertySchema.nullable(),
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
    // A `Date` may stand where a string goes: a tool output is JSON.
    return id === 0 ? null : { address: "", createdAt: new Date(0), id }
  },
})

test("the outputSchema is the full output, with each list as a page", () => {
  expectTypeOf<z.infer<typeof propertySchema>>().toEqualTypeOf<{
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
    debts: Debt[]
    id: number
    investor: Investor | null
  } | null>()
  // A field has `run`'s type for it, or its schema's where `run`'s has none.
  expectTypeOf(getProperty({ fields: "all", id: 1 })).resolves.toEqualTypeOf<{
    address: string
    createdAt: Date
    debts: Debt[]
    id: number
    investor: Investor | null
  } | null>()
  expectTypeOf(
    getProperty({ fields: ["investor.name"], id: 1 })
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
    { debts: Debt[]; id: number } | { address: string; id: number } | null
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
  // So may an agent's call.
  expectTypeOf(
    getProperty.definition.invoke
  ).returns.resolves.toEqualTypeOf<AgentAnswer | null>()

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
  expectTypeOf<{ debts: Debt[]; id: number }>().toExtend<Loaded>()
  expectTypeOf<{ debts: Debt; id: number }>().not.toExtend<Loaded>()
  expectTypeOf<{ address: string }>().not.toExtend<Loaded>()

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: propertySchema,
    // @ts-expect-error: run resolves to a number for address
    run: () => ({ address: 5, id: 1 }),
  })
  defineQuery({
    ...propertyOptions,
    // @ts-expect-error: the query has no field rate
    defaultFields: ["rate"],
    outputSchema: propertySchema,
    run: () => ({ id: 1 }),
  })
})

test("a field typed z.ZodType<Author, Author> checks run, and types the output", () => {
  const authorSchema: z.ZodType<{ name: string }, { name: string }> = z.object({
    name: z.string(),
  })
  const annotatedSchema = z.object({
    author: authorSchema,
    id: z.number(),
    notes: list({ author: authorSchema, id: z.number() }),
  })

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: annotatedSchema,
    // @ts-expect-error: a number is no author
    run: () => ({ author: 42, id: 1 }),
  })
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: annotatedSchema,
    // @ts-expect-error: nor is it in a list
    run: () => ({ id: 1, notes: [{ author: 42, id: 1 }] }),
  })
  // Where `run`'s type has no such field, the field's schema gives the type.
  const getAnnotated = defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: annotatedSchema,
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
    outputSchema: propertySchema,
    run: (_db, { id }) => ({ id }),
  })
  expectTypeOf(getSure({ id: 1 })).resolves.toEqualTypeOf<{ id: number }>()

  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: propertySchema,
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
    outputSchema: propertySchema.nullable(),
    paged: true,
    run: () => ({ hasMore: false, items: [], total: 0 }),
    schema: z.object({}),
  })
  // @ts-expect-error: no outputSchema to pick from
  defineQuery({ ...propertyOptions, defaultFields: [], run: () => ({ id: 1 }) })
})

test("a query with defaultFields needs a Zod object schema without fields, since defineQuery adds it", () => {
  defineQuery({
    ...propertyOptions,
    defaultFields: [],
    outputSchema: propertySchema,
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
    outputSchema: propertySchema,
    run: () => ({ id: 1 }),
    // @ts-expect-error: `fields` is Zeno's own
    schema: z.object({ fields: z.string(), id: z.number() }),
  })
})

test("a paged query answers a page of the records asked for", () => {
  const listProperties = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: propertySchema,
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
})

test("defineQuery's object form returns a DefinedFieldsQuery for a query with defaultFields, and a DefinedPagedFieldsQuery for a paged one", () => {
  const getAddress = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: propertySchema,
    run: (_db, { id }) => ({ address: "", id }),
  })
  const listAddresses = defineQuery({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: propertySchema,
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
      typeof propertySchema,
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
      typeof propertySchema,
      true,
      readonly ["address"]
    >
  ) =>
    defineQuery({ ...options, description: `${options.description} Audited.` })
  const getAddress = withAudit({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: propertySchema,
    run: (_db, { id }) => ({ address: "", id }),
  })
  const listAddresses = withPagedAudit({
    ...propertyOptions,
    defaultFields: ["address"],
    outputSchema: propertySchema,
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
