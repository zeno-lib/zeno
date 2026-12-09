import type { DefineQuery, FieldShape, Page } from "@zeno-lib/db/next"
import { list, record } from "@zeno-lib/db/next"
import { expectTypeOf, test } from "vitest"
import type { ZodNumber, ZodObject, ZodString } from "zod"
import type { QueryFields } from "./query-caller"
import { createQueryCaller } from "./query-caller"

// Types only: `@zeno-lib/db` and `zod` are dev dependencies, for this contract.
declare const defineQuery: DefineQuery<{ readonly db: unknown }>
declare const text: ZodString
declare const number: ZodNumber
declare const byId: ZodObject<{ id: ZodNumber }>
declare const byName: ZodObject<{ name: ZodString }>
declare const object: <TShape extends FieldShape>(
  shape: TShape
) => ZodObject<TShape>

const queries = {
  getProperty: defineQuery({
    defaultFields: ["address"],
    description: "Read a property.",
    name: "get_property",
    outputSchema: object({
      address: text,
      createdAt: text,
      debts: list({ id: number, lender: text }),
      id: number,
      investor: record({ id: number, name: text }),
    }).nullable(),
    // A `Date` may stand where a string goes.
    run: () => (Math.random() > 0.5 ? null : { createdAt: new Date(0), id: 1 }),
    schema: byId,
  }),
  listProperties: defineQuery({
    defaultFields: ["address"],
    description: "List properties.",
    name: "list_properties",
    outputSchema: object({ address: text, city: text, id: number }),
    paged: true,
    run: () => ({ hasMore: false, items: [], total: 0 }),
    schema: byName,
  }),
  selectTitles: defineQuery(byId, () => [{ title: "" }]),
}

const callQuery = createQueryCaller<typeof queries>({ path: "/api/queries" })

test("a query with defaultFields resolves to the fields asked for, its defaults without", () => {
  expectTypeOf(callQuery("getProperty", { id: 1 })).resolves.toEqualTypeOf<{
    address: string
    id: number
  } | null>()
  expectTypeOf(
    callQuery("getProperty", { fields: ["debts.lender", "investor"], id: 1 })
  ).resolves.toEqualTypeOf<{
    debts: { id: number; lender: string }[]
    id: number
    investor: { id: number; name: string } | null
  } | null>()

  // Each value `fields` may hold gives its own output, each field as `run`
  // resolves to it.
  const expanded = Math.random() > 0.5
  expectTypeOf(
    callQuery("getProperty", {
      fields: expanded ? ["createdAt"] : undefined,
      id: 1,
    })
  ).resolves.toEqualTypeOf<
    { createdAt: Date; id: number } | { address: string; id: number } | null
  >()

  // @ts-expect-error: the query has no field rate
  callQuery("getProperty", { fields: ["rate"], id: 1 })
})

test("a paged query with defaultFields resolves to a page of the fields asked for, or of every field for all", () => {
  expectTypeOf(
    callQuery("listProperties", { name: "a" })
  ).resolves.toEqualTypeOf<Page<{ address: string; id: number }>>()
  expectTypeOf(
    callQuery("listProperties", { fields: ["city"], limit: 5, name: "a" })
  ).resolves.toEqualTypeOf<Page<{ city: string; id: number }>>()
  expectTypeOf(
    callQuery("listProperties", { fields: "all", name: "a" })
  ).resolves.toEqualTypeOf<
    Page<{ address: string; city: string; id: number }>
  >()
})

test("a query without defaultFields resolves to what it returns, and takes no fields", () => {
  expectTypeOf(callQuery("selectTitles", { id: 1 })).resolves.toEqualTypeOf<
    { title: string }[]
  >()
  // @ts-expect-error: a query without defaultFields takes none
  callQuery("selectTitles", { fields: ["title"], id: 1 })
  expectTypeOf<QueryFields<typeof queries, "selectTitles">>().toBeNever()
})
