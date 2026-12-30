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
const propertySchema = z.object({
  address: z.string(),
  city: z.string(),
  debts: list(
    { amount: z.number(), id: z.number(), lender: z.string() },
    { limit: 2 }
  ).describe("The property's debts"),
  id: z.number(),
  investor: record({ id: z.number(), name: z.string() }),
})
type Shape = typeof propertySchema.shape

const debts = [
  { amount: 100, id: 1, lender: "UBS", rate: 0.01 },
  { amount: 200, id: 2, lender: "ZKB", rate: 0.02 },
  { amount: 300, id: 3, lender: "Raiffeisen", rate: 0.03 },
]

// What run loads, with keys the query doesn't answer.
const property = {
  address: "Bahnhofstrasse 1",
  city: "Zurich",
  debts,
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
    outputSchema: propertySchema.nullable(),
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
      debts: [
        { amount: 100, id: 1, lender: "UBS" },
        { amount: 200, id: 2, lender: "ZKB" },
        { amount: 300, id: 3, lender: "Raiffeisen" },
      ],
      id: 7,
    })
    // An agent gets a list's first rows, and how many it has.
    await expect(
      query.definition.invoke({ fields: ["debts"], id: 7 }, requestContext)
    ).resolves.toEqual({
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
    await expect(definePropertyQuery(() => null)({ id: 7 })).resolves.toBe(null)
  })

  it("answers every field for all, and null for a record that is null", async () => {
    const query = definePropertyQuery(() => ({ ...property, investor: null }))

    await expect(query({ fields: "all", id: 7 })).resolves.toEqual({
      address: "Bahnhofstrasse 1",
      city: "Zurich",
      debts: [
        { amount: 100, id: 1, lender: "UBS" },
        { amount: 200, id: 2, lender: "ZKB" },
        { amount: 300, id: 3, lender: "Raiffeisen" },
      ],
      id: 7,
      investor: null,
    })
  })

  it("answers both fields asked for of one list", async () => {
    await expect(
      definePropertyQuery()({ fields: ["debts.amount", "debts.lender"], id: 7 })
    ).resolves.toEqual({
      debts: [
        { amount: 100, id: 1, lender: "UBS" },
        { amount: 200, id: 2, lender: "ZKB" },
        { amount: 300, id: 3, lender: "Raiffeisen" },
      ],
      id: 7,
    })
  })

  it("hands run what was asked for, so it can skip a slow part", async () => {
    let asked: Selection<Shape> | undefined
    await definePropertyQuery((_db, input) => {
      asked = input.fields
      return property
    }).definition.invoke(
      { fields: ["city", "debts.lender"], id: 7 },
      requestContext
    )

    expect(asked?.has("debts.lender")).toBe(true)
    expect(asked?.has("debts.amount")).toBe(false)
    expect(asked?.has("investor")).toBe(false)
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
        return { id: 7, tags: [{ id: 1 }] }
      },
      schema: byId,
    })({ fields: ["tags"], id: 7 })
    expect(paths).toEqual(["tags"])
  })

  it("cuts a list inside a record or a list's rows for an agent only", async () => {
    const notes = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const notesField = list({ id: z.number() }, { limit: 1 })
    const getOwner = defineTestQuery({
      defaultFields: ["deals.notes", "owner.notes"],
      description: "Read an owner.",
      name: "get_owner",
      outputSchema: z.object({
        deals: list({ id: z.number(), notes: notesField }),
        id: z.number(),
        owner: record({ id: z.number(), notes: notesField }),
      }),
      run: () => ({
        deals: [{ id: 5, notes }],
        id: 7,
        owner: { id: 9, notes },
      }),
      schema: byId,
    })
    const firstNote = { hasMore: true, items: [{ id: 1 }], total: 3 }

    await expect(getOwner({ id: 7 })).resolves.toEqual({
      deals: [{ id: 5, notes }],
      id: 7,
      owner: { id: 9, notes },
    })
    await expect(
      getOwner.definition.invoke({ id: 7 }, requestContext)
    ).resolves.toEqual({
      deals: { hasMore: false, items: [{ id: 5, notes: firstNote }], total: 1 },
      id: 7,
      owner: { id: 9, notes: firstNote },
    })
  })

  it("throws when run leaves out a field asked for", async () => {
    const { city: _city, ...withoutCity } = property

    await expect(
      definePropertyQuery(() => withoutCity)({ fields: ["city"], id: 7 })
    ).rejects.toThrow(
      '"get_property" left out city, which the caller asked for'
    )
    await expect(
      definePropertyQuery(() => ({
        ...property,
        debts: [{ amount: 100, id: 1 }],
      }))({ fields: ["debts.lender"], id: 7 })
    ).rejects.toThrow('"get_property" left out debts[0].lender')
    await expect(
      definePropertyQuery(() => ({ ...property, investor: { id: 9 } }))({
        fields: ["investor.name"],
        id: 7,
      })
    ).rejects.toThrow('"get_property" left out investor.name')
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

  it("names the first ten of a long list of unknown paths, and counts the rest", async () => {
    const fields = Array.from({ length: 50_000 }, (_, index) => `x${index}`)

    await expect(
      definePropertyQuery()({ fields: fields as never, id: 7 })
    ).rejects.toMatchObject({
      issues: [
        {
          message: expect.stringContaining(
            '"x9" and 49990 more are not fields of get_property: pick from address'
          ),
        },
      ],
    })
  })

  it("describes fields to a tool list, as an agent reads it", () => {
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
        .object({ id: z.number(), investor: propertySchema.shape.investor })
        .nullable(),
      run: () => null,
      schema: byId,
    })
    expect(getInvestor.definition.description).toBe("Read an investor.")
    expect(fieldsText(getInvestor.definition)).toContain('"investor"')
    expect(fieldsText(getInvestor.definition)).toContain("only the ids")
  })

  it("names the limit of a list inside a record or a list too", () => {
    const debtsField = propertySchema.shape.debts
    const { definition } = defineTestQuery({
      defaultFields: [],
      description: "Read an owner.",
      name: "get_owner",
      outputSchema: z.object({
        id: z.number(),
        investor: record({ debts: debtsField, id: z.number() }),
        properties: list({ debts: debtsField, id: z.number() }),
      }),
      run: () => ({
        id: 7,
        investor: null,
        properties: [],
      }),
      schema: byId,
    })

    expect(definition.description).toContain("2 for investor.debts")
    expect(definition.description).toContain("2 for properties.debts")
  })

  it("keeps the description of the query's own schema", () => {
    const { definition } = defineTestQuery({
      defaultFields: ["address"],
      description: "Read a property.",
      name: "get_property",
      outputSchema: propertySchema,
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
        outputSchema: propertySchema,
        run: () => property,
        schema: z.object({ fields: z.string() }),
      } as never)
    ).toThrow("adds fields to its schema")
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
      outputSchema: propertySchema,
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
    expect(query.definition.paged.defaultLimit).toBe(20)
  })

  it("gives your own code every row of an item's list, and an agent its first rows", async () => {
    const query = defineTestQuery({
      defaultFields: ["debts.lender"],
      description: "List properties.",
      name: "list_properties",
      outputSchema: propertySchema,
      paged: true,
      run: () => ({ hasMore: false, items: [property], total: 1 }),
      schema: z.object({}),
    })

    await expect(query({})).resolves.toEqual({
      hasMore: false,
      items: [
        {
          debts: [
            { id: 1, lender: "UBS" },
            { id: 2, lender: "ZKB" },
            { id: 3, lender: "Raiffeisen" },
          ],
          id: 7,
        },
      ],
      total: 1,
    })
    await expect(query.definition.invoke({}, requestContext)).resolves.toEqual({
      hasMore: false,
      items: [
        {
          debts: {
            hasMore: true,
            items: [
              { id: 1, lender: "UBS" },
              { id: 2, lender: "ZKB" },
            ],
            total: 3,
          },
          id: 7,
        },
      ],
      total: 1,
    })
  })
})
