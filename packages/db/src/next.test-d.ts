import type { JwtPayload } from "@supabase/supabase-js"
import { expectTypeOf, test } from "vitest"
import { z } from "zod"
import type { DrizzleClient } from "./clients.ts"
import type {
  ChangeDescription,
  FormMutationError,
  FormMutationResult,
} from "./next.ts"
import { createRequestDb } from "./next.ts"

const { defineMutation, defineFormMutation, defineQuery } = createRequestDb({
  supabase: () => ({
    auth: {
      getClaims: () => Promise.resolve({ data: null, error: null }),
    },
  }),
})

test("the mutation takes the schema's input and resolves to the handler's result", () => {
  const schema = z.object({ id: z.string().transform(Number) })
  const mutation = defineMutation(schema, (db, input, context) => {
    expectTypeOf(db).toEqualTypeOf<DrizzleClient>()
    expectTypeOf(input).toEqualTypeOf<{ id: number }>()
    expectTypeOf(context.claims).toEqualTypeOf<JwtPayload>()
    return Promise.resolve(input.id)
  })

  expectTypeOf(mutation).parameter(0).toEqualTypeOf<{ id: string }>()
  expectTypeOf(mutation).returns.toEqualTypeOf<Promise<number>>()
})

test("a synchronous handler still yields an async mutation", () => {
  const mutation = defineMutation(z.number(), (_db, input) => input > 0)

  expectTypeOf(mutation).returns.toEqualTypeOf<Promise<boolean>>()
})

test("a result that may be undefined resolves to null instead", () => {
  const mutation = defineMutation(z.number(), (_db, input) =>
    Promise.resolve(input > 0 ? { id: input } : undefined)
  )

  expectTypeOf(mutation).returns.toEqualTypeOf<Promise<{ id: number } | null>>()
})

test("a handler with no result resolves to null", () => {
  const mutation = defineMutation(z.number(), async () => {
    await Promise.resolve()
  })

  expectTypeOf(mutation).returns.toEqualTypeOf<Promise<null>>()
})

test("defineFormMutation takes the schema's input and resolves to a FormMutationResult", () => {
  const schema = z.object({ id: z.string().transform(Number) })
  const mutation = defineFormMutation(schema, (db, input) => {
    expectTypeOf(db).toEqualTypeOf<DrizzleClient>()
    expectTypeOf(input).toEqualTypeOf<{ id: number }>()
    return Promise.resolve({ saved: input.id })
  })

  expectTypeOf(mutation).parameter(0).toEqualTypeOf<{ id: string }>()
  expectTypeOf(mutation).returns.toEqualTypeOf<
    Promise<FormMutationResult<{ saved: number }>>
  >()
})

test("a FormMutationResult narrows on ok", async () => {
  const mutation = defineFormMutation(z.number(), (_db, input) => input > 0)
  const result = await mutation(1)

  if (result.ok) {
    expectTypeOf(result.data).toEqualTypeOf<boolean>()
  } else {
    expectTypeOf(result.error).toEqualTypeOf<FormMutationError>()
    expectTypeOf(result.error.fieldErrors).toEqualTypeOf<
      Record<string, string[]>
    >()
  }
})

test("the object form types its handler from the schema and keeps the mutation's types", () => {
  const schema = z.object({ id: z.string().transform(Number) })
  const mutation = defineMutation({
    describeChange: (_db, input) => {
      expectTypeOf(input).toEqualTypeOf<{ id: number }>()
      return {
        changes: [{ field: "id", from: null, to: input.id }],
        entity: "Row",
      }
    },
    description: "Save a row.",
    name: "save_row",
    run: (db, input, context) => {
      expectTypeOf(db).toEqualTypeOf<DrizzleClient>()
      expectTypeOf(input).toEqualTypeOf<{ id: number }>()
      expectTypeOf(context.via).toEqualTypeOf<string | null>()
      return Promise.resolve(input.id)
    },
    schema,
  })

  expectTypeOf(mutation).parameter(0).toEqualTypeOf<{ id: string }>()
  expectTypeOf(mutation).returns.toEqualTypeOf<Promise<number>>()
  expectTypeOf(mutation.definition.invoke).returns.toEqualTypeOf<
    Promise<number>
  >()
  expectTypeOf(mutation.definition.readOnly).toEqualTypeOf<false>()
  expectTypeOf(mutation.definition.describe).returns.toEqualTypeOf<
    Promise<ChangeDescription | null>
  >()
})

test("a mutation's definition has describeChange only when it was given", () => {
  const described = defineMutation({
    describeChange: () => ({ changes: [], entity: "Row" }),
    description: "Save a row.",
    name: "save_row",
    run: (_db, input) => input,
    schema: z.number(),
  })
  const undescribed = defineFormMutation({
    description: "Save a row.",
    name: "save_row",
    run: (_db, input) => input,
    schema: z.number(),
  })

  expectTypeOf<undefined>().not.toExtend<
    typeof described.definition.describeChange
  >()
  expectTypeOf<undefined>().toExtend<
    typeof undescribed.definition.describeChange
  >()
})

test("a query's definition is read-only and has no describeChange", () => {
  const query = defineQuery({
    description: "Read a row.",
    name: "get_row",
    run: (_db, input) => input,
    schema: z.number(),
  })

  expectTypeOf(query.definition.readOnly).toEqualTypeOf<true>()
  expectTypeOf(query.definition).not.toHaveProperty("describeChange")
  expectTypeOf(query.definition).not.toHaveProperty("describe")
})

test("a paged query hands run limit and offset, and must resolve to a page", () => {
  const query = defineQuery({
    description: "List rows.",
    name: "list_rows",
    paged: true,
    run: (_db, input) => {
      expectTypeOf(input).toEqualTypeOf<
        { status?: string } & {
          readonly limit: number
          readonly offset: number
        }
      >()
      return { hasMore: false, items: [input.status], total: 1 }
    },
    schema: z.object({ status: z.string().optional() }),
  })

  expectTypeOf(query)
    .parameter(0)
    .toExtend<{ limit?: number; offset?: number }>()
  expectTypeOf(query.definition.paged.maxLimit).toEqualTypeOf<number>()

  defineQuery({
    description: "List rows.",
    name: "list_rows",
    // @ts-expect-error: a paged query resolves to `{ items, total, hasMore }`
    paged: true,
    run: () => [1, 2],
    schema: z.object({}),
  })
})

test("a paged query takes bounds declared as const", () => {
  const bounds = { maxLimit: 10 } as const
  defineQuery({
    description: "List rows.",
    name: "list_rows",
    paged: bounds,
    run: (_db, { limit, offset }) => ({
      hasMore: false,
      items: [],
      total: limit + offset,
    }),
    schema: z.object({}),
  })
})

test("a query's run must return what its outputSchema takes, as JSON", () => {
  const postSchema = z.object({
    id: z.number(),
    publishedAt: z.iso.datetime(),
    title: z.string(),
  })
  const postOptions = {
    description: "Read a post.",
    name: "get_post",
    schema: z.object({ id: z.number() }),
  }

  // A `Date` is its ISO string as JSON, `undefined` is `null`, and a key the
  // schema leaves out is dropped.
  defineQuery({
    ...postOptions,
    outputSchema: postSchema.nullable(),
    run: (_db, { id }) =>
      Promise.resolve(
        id > 0
          ? { body: "…", id, publishedAt: new Date(0), title: "Launch" }
          : undefined
      ),
  })
  defineQuery({
    ...postOptions,
    outputSchema: postSchema,
    // @ts-expect-error: the schema takes no null title
    run: (_db, { id }) => ({ id, publishedAt: "", title: null }),
  })
  defineQuery({
    ...postOptions,
    outputSchema: postSchema,
    // @ts-expect-error: `undefined` answers `null`, which the schema refuses
    run: () => undefined,
  })

  // JSON leaves out a key whose value is `undefined`, so a field the schema
  // needs refuses it, even one that may be `null`.
  defineQuery({
    ...postOptions,
    outputSchema: z.object({ title: z.string().nullable() }),
    // @ts-expect-error: the tool output would have no title
    run: (_db) => ({ title: undefined }),
  })
})

test("run may compute a literal its outputSchema lists", () => {
  const postStateOptions = {
    description: "Read a post's state.",
    name: "get_post_state",
    schema: z.object({ id: z.number() }),
  }
  const stateSchema = z.object({ status: z.enum(["draft", "published"]) })

  // TypeScript gives what `run` returns the schema's types, so a literal it
  // computes stays one, and a screen gets the schema's literals.
  const query = defineQuery({
    ...postStateOptions,
    outputSchema: stateSchema,
    run: (_db, { id }) => ({ status: id > 0 ? "published" : "draft" }),
  })
  expectTypeOf(query).returns.toEqualTypeOf<
    Promise<{ status: "draft" | "published" }>
  >()
  defineQuery({
    ...postStateOptions,
    outputSchema: z.object({ pinned: z.literal(true), rank: z.literal(1) }),
    run: async (_db) => ({ pinned: true, rank: 1 }),
  })
  defineQuery({
    ...postStateOptions,
    outputSchema: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("post"), title: z.string() }),
      z.object({ kind: z.literal("gone") }),
    ]),
    run: (_db, { id }) =>
      id > 0 ? { kind: "post", title: "Launch" } : { kind: "gone" },
  })
  defineQuery({
    ...postStateOptions,
    outputSchema: stateSchema,
    paged: true,
    run: (_db, { id }) => ({
      hasMore: false,
      items: [{ status: id > 0 ? "published" : "draft" }],
      total: 1,
    }),
  })
  defineQuery({
    ...postStateOptions,
    outputSchema: stateSchema,
    // @ts-expect-error: the schema takes no "archived" status
    run: (_db) => ({ status: "archived" }),
  })
})

test("a query's export keeps the type run returns, with an outputSchema or without", () => {
  const postOptions = {
    description: "Read a post.",
    name: "get_post",
    schema: z.object({ id: z.number() }),
  }

  // The outputSchema leaves `body` out for an agent only.
  const checked = defineQuery({
    ...postOptions,
    outputSchema: z.object({ id: z.number(), publishedAt: z.iso.datetime() }),
    run: (_db, { id }) => ({ body: "…", id, publishedAt: new Date(0) }),
  })
  expectTypeOf(checked).returns.toEqualTypeOf<
    Promise<{ body: string; id: number; publishedAt: Date }>
  >()
  const unchecked = defineQuery({
    ...postOptions,
    run: () => ({ status: "draft", tags: [] }),
  })
  expectTypeOf(unchecked).returns.toEqualTypeOf<
    Promise<{ status: string; tags: never[] }>
  >()
})

test("a paged query's outputSchema is one item's", () => {
  defineQuery({
    description: "List posts.",
    name: "list_posts",
    outputSchema: z.object({ id: z.number() }),
    paged: true,
    run: () => ({
      hasMore: false,
      items: [{ id: 1, title: "Launch" }],
      total: 1,
    }),
    schema: z.object({}),
  })
  // A variable, so that TypeScript reports every overload's error on one line.
  const textIds = {
    description: "List posts.",
    name: "list_posts",
    outputSchema: z.object({ id: z.number() }),
    paged: true as const,
    run: () => ({ hasMore: false, items: [{ id: "1" }], total: 1 }),
    schema: z.object({}),
  }
  // @ts-expect-error: each item needs a numeric id
  defineQuery(textIds)
})

test("a field that coerces takes what run reads, such as a numeric column's string", () => {
  defineQuery({
    description: "Read an invoice.",
    name: "get_invoice",
    outputSchema: z.object({ total: z.coerce.number() }),
    // Drizzle reads a `numeric` column as a string.
    run: () => ({ total: "12.50" }),
    schema: z.object({ id: z.number() }),
  })
})

test("a recursive outputSchema also checks run below the first level", () => {
  interface Comment {
    body: string
    replies: Comment[]
  }
  const typedSchema = z.object({
    body: z.string(),
    get replies(): z.ZodArray<typeof typedSchema> {
      return z.array(typedSchema)
    },
  })
  const annotatedSchema: z.ZodType<Comment, Comment> = z.object({
    body: z.string(),
    get replies() {
      return z.array(annotatedSchema)
    },
  })
  const commentOptions = {
    description: "Read a comment.",
    name: "get_comment",
    schema: z.object({ id: z.number() }),
  }

  defineQuery({
    ...commentOptions,
    outputSchema: typedSchema,
    run: () => ({ body: "", replies: [{ body: "", replies: [] }] }),
  })
  defineQuery({
    ...commentOptions,
    outputSchema: typedSchema,
    // @ts-expect-error: a reply's body is text
    run: () => ({ body: "", replies: [{ body: 1, replies: [] }] }),
  })
  defineQuery({
    ...commentOptions,
    outputSchema: annotatedSchema,
    // @ts-expect-error: so it is with both types given
    run: () => ({ body: "", replies: [{ body: 1, replies: [] }] }),
  })
})

test("z.json() works as an outputSchema, and refuses a Map", () => {
  const postMetadataOptions = {
    description: "Read a post's metadata.",
    name: "get_post_metadata",
    outputSchema: z.json(),
    schema: z.object({ id: z.number() }),
  }

  defineQuery({
    ...postMetadataOptions,
    run: () => ({ tags: ["launch", { pinned: true }] }),
  })
  defineQuery({
    ...postMetadataOptions,
    // @ts-expect-error: JSON sends a `Map` as `{}`
    run: () => ({ tags: new Map<string, string>() }),
  })
})

test("a mutation takes no outputSchema", () => {
  defineMutation({
    description: "Save a row.",
    name: "save_row",
    // @ts-expect-error: only a query answers with an outputSchema
    outputSchema: z.number(),
    run: (_db, input) => input,
    schema: z.number(),
  })
})

test("the object form of defineFormMutation resolves to a FormMutationResult", () => {
  const mutation = defineFormMutation({
    description: "Save a row.",
    name: "save_row",
    run: (_db, input) => ({ saved: input }),
    schema: z.number(),
  })

  expectTypeOf(mutation.definition.invoke).returns.toEqualTypeOf<
    Promise<FormMutationResult<{ saved: number }>>
  >()
})

test("a positional mutation carries no definition", () => {
  const mutation = defineMutation(z.number(), (_db, input) => input)

  // @ts-expect-error: only the object form has one
  expectTypeOf(mutation.definition).toBeUnknown()
})

test("allow's input is the schema's output, and it must return a boolean", () => {
  const schema = z.object({ id: z.string().transform(Number) })

  defineMutation({
    allow: (db, input, context) => {
      expectTypeOf(db).toEqualTypeOf<DrizzleClient>()
      expectTypeOf(input).toEqualTypeOf<{ id: number }>()
      expectTypeOf(context.claims).toEqualTypeOf<JwtPayload>()
      return Promise.resolve(true)
    },
    description: "Save one row.",
    name: "save_row",
    run: () => null,
    schema,
  })
  const guarded = defineFormMutation(schema, {
    allow: (_db, input) => {
      expectTypeOf(input).toEqualTypeOf<{ id: number }>()
      return true
    },
    run: (_db, input) => {
      expectTypeOf(input).toEqualTypeOf<{ id: number }>()
      return input.id
    },
  })
  expectTypeOf(guarded).returns.resolves.toEqualTypeOf<
    FormMutationResult<number>
  >()
  defineMutation(schema, {
    // @ts-expect-error allow must return a boolean
    allow: () => "yes",
    run: () => null,
  })
})

test("a paged query's schema must be a Zod object, since paged adds limit and offset to it", () => {
  defineQuery({
    description: "List rows.",
    name: "list_rows",
    // @ts-expect-error: no overload takes paged with a union schema
    paged: true,
    run: () => ({ hasMore: false, items: [], total: 0 }),
    schema: z.union([
      z.object({ id: z.number() }),
      z.object({ slug: z.string() }),
    ]),
  })
})
