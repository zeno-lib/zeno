import { describe, expect, it, vi } from "vitest"
import { z } from "zod"
import {
  defineTestQuery,
  inputJsonSchemaOf,
  outputJsonSchemaOf,
  requestContext,
  validateWith,
} from "../fixtures.test-utils.ts"
import type { RunRecord } from "./output.ts"
import type { Selection } from "./selection.ts"
import { list, record } from "./shape.ts"

// `.describe()` keeps a list a list.
const Property = z.object({
  address: z.string(),
  city: z.string(),
  debts: list(
    { amount: z.number(), id: z.number(), lender: z.string() },
    { limit: 2 }
  ).describe("The property's debts"),
  id: z.number(),
  investor: record({ id: z.number(), name: z.string() }),
})
type Shape = typeof Property.shape

const debts = [
  { amount: 100, id: 1, lender: "UBS", rate: 0.01 },
  { amount: 200, id: 2, lender: "ZKB", rate: 0.02 },
  { amount: 300, id: 3, lender: "Raiffeisen", rate: 0.03 },
]

// What run loads, with keys the query doesn't answer.
const property = {
  address: "Bahnhofstrasse 1",
  city: "Zurich",
  debts: { items: debts, total: 3 },
  id: 7,
  internal: "kept out",
  investor: { id: 9, name: "Ada", secret: "kept out" },
}

// Strict, so a test fails if the query doesn't add `fields` to it.
const byId = z.object({ id: z.number() }).strict()

type Run = (
  db: string,
  input: { readonly fields: Selection<Shape>; readonly id: number }
) => RunRecord<Shape> | null | undefined

const definePropertyQuery = (run: Run = () => property) =>
  defineTestQuery({
    defaultFields: ["address"],
    description: "Read a property.",
    name: "get_property",
    outputSchema: Property.nullable(),
    run,
    schema: byId,
  })

// What a tool list tells a model of a query's `fields` argument.
const fieldsText = ({ schema }: { readonly schema: unknown }) =>
  (inputJsonSchemaOf(schema).properties.fields as { description: string })
    .description

describe("a query with defaultFields", () => {
  it("answers its id and the default fields, or the fields asked for", async () => {
    const query = definePropertyQuery()

    await expect(query({ id: 7 })).resolves.toEqual({
      address: "Bahnhofstrasse 1",
      id: 7,
    })
    await expect(
      query({ fields: ["city", "investor.name"], id: 7 })
    ).resolves.toEqual({
      city: "Zurich",
      id: 7,
      investor: { id: 9, name: "Ada" },
    })
    await expect(query({ fields: ["debts"], id: 7 })).resolves.toEqual({
      debts: {
        hasMore: true,
        items: [
          { amount: 100, id: 1, lender: "UBS" },
          { amount: 200, id: 2, lender: "ZKB" },
        ],
        total: 3,
      },
      id: 7,
    })
    // A model often sends `null` for an argument it leaves out.
    await expect(
      query.definition.invoke({ fields: null, id: 7 }, requestContext)
    ).resolves.toEqual({ address: "Bahnhofstrasse 1", id: 7 })
    await expect(definePropertyQuery(() => undefined)({ id: 7 })).resolves.toBe(
      null
    )
  })

  it("hands run what was asked for, so it loads only that", async () => {
    let asked: Selection<Shape> | undefined
    await definePropertyQuery((_db, input) => {
      asked = input.fields
      return property
    })({ fields: ["city", "debts.lender"], id: 7 })

    expect(
      asked?.columns({ address: "street", city: ["zip", "city"] })
    ).toEqual({ city: true, id: true, zip: true })
    expect(asked?.has("debts.lender")).toBe(true)
    expect(asked?.has("debts.amount")).toBe(false)
    expect(asked?.list("debts")?.limit).toBe(2)
    expect(asked?.list("debts")?.fields.toJSON()).toEqual(["lender"])
    expect(asked?.record("investor")).toBeUndefined()
    expect(asked?.toJSON()).toEqual(["city", "debts.lender"])

    // A list whose rows hold only an `id` is in the log too.
    let paths: string[] | undefined
    await defineTestQuery({
      defaultFields: [],
      description: "Read a property's tags.",
      name: "get_tags",
      outputSchema: z.object({
        id: z.number(),
        tags: list({ id: z.number() }),
      }),
      run: (_db, input) => {
        paths = input.fields.toJSON()
        return { id: 7, tags: { items: [{ id: 1 }], total: 1 } }
      },
      schema: byId,
    })({ fields: ["tags"], id: 7 })
    expect(paths).toEqual(["tags"])
  })

  it("answers every row of a list for rows: all, which only the export takes", async () => {
    let limit: number | undefined = 0
    const query = definePropertyQuery((_db, input) => {
      limit = input.fields.list("debts")?.limit
      return property
    })

    await expect(
      query({ fields: ["debts.lender"], id: 7, rows: "all" })
    ).resolves.toMatchObject({
      debts: { hasMore: false, items: { length: 3 }, total: 3 },
    })
    expect(limit).toBeUndefined()
    // A tool's schema leaves `rows` to the query's own, which refuses it here.
    await expect(
      query.definition.invoke(
        { fields: ["debts.lender"], id: 7, rows: "all" },
        requestContext
      )
    ).rejects.toBeInstanceOf(z.ZodError)
  })

  it("answers every row of a list inside a record too", async () => {
    let asked: unknown
    const getOwner = defineTestQuery({
      defaultFields: ["owner.notes"],
      description: "Read an owner.",
      name: "get_owner",
      outputSchema: z.object({
        id: z.number(),
        owner: record({
          id: z.number(),
          notes: list({ id: z.number() }, { limit: 1 }),
        }),
      }),
      run: (_db, input) => {
        asked = { limit: input.fields.record("owner")?.list("notes")?.limit }
        const items = [{ id: 1 }, { id: 2 }, { id: 3 }]
        return { id: 7, owner: { id: 9, notes: { items, total: 3 } } }
      },
      schema: byId,
    })

    await expect(getOwner({ id: 7, rows: "all" })).resolves.toMatchObject({
      owner: { notes: { hasMore: false, items: { length: 3 }, total: 3 } },
    })
    expect(asked).toEqual({ limit: undefined })
  })

  it("throws when run leaves out a field asked for, or rows of a list when every row was asked for", async () => {
    const { city: _city, ...withoutCity } = property
    const query = definePropertyQuery(() => ({
      ...withoutCity,
      debts: { items: debts.slice(0, 2), total: 3 },
    }))

    await expect(query({ fields: ["city"], id: 7 })).rejects.toThrow(
      '"get_property" left out city, which the caller asked for'
    )
    await expect(
      query({ fields: ["debts"], id: 7, rows: "all" })
    ).rejects.toThrow("loaded 2 of the 3 rows of debts")
  })

  it("refuses a path it doesn't have before it runs", async () => {
    const run = vi.fn(() => property)
    const query = definePropertyQuery(run)
    const validate = validateWith(query.definition.schema)

    await expect(
      query({ fields: ["debts.rate"] as never, id: 7 })
    ).rejects.toMatchObject({
      issues: [
        {
          message: expect.stringContaining(
            '"debts.rate" is not a field of get_property: pick from address'
          ),
        },
      ],
    })
    await expect(
      validate({ fields: ["city", "rate", 5], id: 7 })
    ).resolves.toMatchObject({
      issues: [
        {
          message: expect.stringContaining('"rate", 5 are not fields'),
          path: ["fields"],
        },
      ],
    })
    await expect(validate({ fields: "city", id: 7 })).resolves.toMatchObject({
      issues: [{ message: 'fields must be a list of paths, or "all"' }],
    })
    expect(run).not.toHaveBeenCalled()
  })

  it("describes fields to a tool list, without rows", () => {
    const { definition } = definePropertyQuery()
    const input = inputJsonSchemaOf(definition.schema)

    expect(input).toMatchObject({
      additionalProperties: false,
      properties: {
        fields: {
          anyOf: [
            {
              items: {
                enum: [
                  "address",
                  "city",
                  "debts",
                  "debts.amount",
                  "debts.lender",
                  "investor",
                  "investor.name",
                ],
              },
              type: "array",
            },
            { const: "all" },
          ],
          default: ["address"],
        },
        id: { type: "number" },
      },
    })
    expect(input.properties).not.toHaveProperty("rows")
    // A nested path is the example, so the model sees a list can be asked
    // for whole or by its fields.
    expect(fieldsText(definition)).toContain('"debts"')
    // The model reads the paths once, on fields. The description gains only
    // each list's limit, and a query without lists keeps its own.
    expect(definition.description).toContain("up to 2 for debts")
    expect(definition.description).not.toContain("Which fields to return")
    const getInvestor = defineTestQuery({
      defaultFields: [],
      description: "Read an investor.",
      name: "get_investor",
      outputSchema: z
        .object({ id: z.number(), investor: Property.shape.investor })
        .nullable(),
      run: () => null,
      schema: byId,
    })
    expect(getInvestor.definition.description).toBe("Read an investor.")
    expect(fieldsText(getInvestor.definition)).toContain('"investor"')
    expect(fieldsText(getInvestor.definition)).toContain("only the ids")
  })

  it("keeps the description of the query's own schema", () => {
    const { definition } = defineTestQuery({
      defaultFields: ["address"],
      description: "Read a property.",
      name: "get_property",
      outputSchema: Property,
      run: () => property,
      schema: byId.describe("Which property to read"),
    })

    expect(inputJsonSchemaOf(definition.schema)).toMatchObject({
      description: "Which property to read",
    })
  })

  it("shows an outputSchema with every field but id optional", () => {
    const { outputSchema } = definePropertyQuery().definition

    expect(outputJsonSchemaOf(outputSchema)).toMatchObject({
      anyOf: [
        {
          additionalProperties: false,
          properties: {
            debts: {
              additionalProperties: false,
              description: "The property's debts",
              properties: {
                items: {
                  items: {
                    properties: { lender: { type: "string" } },
                    required: ["id"],
                  },
                },
              },
              required: ["hasMore", "items", "total"],
            },
            investor: {
              anyOf: [{ required: ["id"], type: "object" }, { type: "null" }],
            },
          },
          required: ["id"],
          type: "object",
        },
        { type: "null" },
      ],
    })
  })

  it("refuses a schema it can't add fields to", () => {
    expect(() =>
      defineTestQuery({
        defaultFields: [],
        description: "Read a property.",
        name: "get_property",
        outputSchema: Property,
        run: () => property,
        schema: z.object({ rows: z.string() }),
      } as never)
    ).toThrow("adds fields and rows to its schema")
  })
})

describe("a paged query with defaultFields", () => {
  it("picks the fields of each item, and puts the item's outputSchema in the page", async () => {
    // `rows` is not part of a page, so the output leaves it out.
    const run = vi.fn(() => ({
      hasMore: false,
      items: [property],
      rows: [property],
      total: 1,
    }))
    const query = defineTestQuery({
      defaultFields: ["city"],
      description: "List properties.",
      name: "list_properties",
      outputSchema: Property,
      paged: true,
      run,
      schema: z.object({}).strict(),
    })

    await expect(query({ limit: 5 })).resolves.toEqual({
      hasMore: false,
      items: [{ city: "Zurich", id: 7 }],
      total: 1,
    })
    expect(run).toHaveBeenCalledWith(
      requestContext.db,
      expect.objectContaining({ limit: 5, offset: 0 }),
      requestContext
    )
    expect(outputJsonSchemaOf(query.definition.outputSchema)).toMatchObject({
      properties: {
        items: { items: { required: ["id"], type: "object" } },
      },
      required: ["hasMore", "items", "total"],
    })
    expect(inputJsonSchemaOf(query.definition.schema).properties).toMatchObject(
      { fields: { default: ["city"] }, limit: { default: 20 } }
    )
  })

  it("answers hasMore false once the next page would start past maxOffset", async () => {
    const query = defineTestQuery({
      defaultFields: ["city"],
      description: "List properties.",
      name: "list_properties",
      outputSchema: Property,
      paged: { maxOffset: 10 },
      run: () => ({ hasMore: true, items: [property], total: 100 }),
      schema: z.object({}).strict(),
    })

    // The next page starts at 10, the largest offset the query takes.
    await expect(query({ limit: 5, offset: 5 })).resolves.toMatchObject({
      hasMore: true,
    })
    // It would start at 11.
    await expect(query({ limit: 5, offset: 6 })).resolves.toMatchObject({
      hasMore: false,
      total: 100,
    })
    await expect(
      query.definition.invoke({ limit: 5, offset: 6 }, requestContext)
    ).resolves.toMatchObject({ hasMore: false, total: 100 })
  })
})
