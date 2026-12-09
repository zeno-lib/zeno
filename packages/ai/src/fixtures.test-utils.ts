import type { RequestContext } from "@zeno-lib/db/next"
import { createRequestDb, list, UnauthenticatedError } from "@zeno-lib/db/next"
import { z } from "zod"

// Real definitions from `@zeno-lib/db`. Nothing here touches `db`, and
// postgres-js connects on the first query only, so the URL is never dialled.
const { defineMutation, defineFormMutation, defineQuery, getBearerContext } =
  createRequestDb({
    bearer: {
      client: (clientId) => (clientId === "claude" ? "Claude" : null),
      supabase: () =>
        ({
          auth: {
            // "good" is user-1's token, "other" user-2's.
            getClaims: (token?: string) => {
              const sub = { good: "user-1", other: "user-2" }[token ?? ""]
              return Promise.resolve(
                sub
                  ? {
                      data: {
                        claims: {
                          client_id: "claude",
                          role: "authenticated",
                          sub,
                        },
                      },
                      error: null,
                    }
                  : { data: null, error: new UnauthenticatedError("bad token") }
              )
            },
            getUser: () => Promise.reject(new Error("not used")),
          },
        }) as never,
    },
    connectionString: "postgres://user:password@127.0.0.1:1/unused",
    supabase: () => ({
      auth: { getClaims: () => Promise.resolve({ data: null, error: null }) },
    }),
  })

export { getBearerContext }

export const context: RequestContext = {
  claims: { sub: "user-1" } as RequestContext["claims"],
  db: undefined as never,
  via: "AI assistant",
}

/** Records what each `run` received, to assert the definition parsed once. */
export const received: unknown[] = []

// The output (a number) is not valid input (a string): a second parse fails.
const idSchema = z.object({ id: z.string().transform(Number) })

export const getPostQuery = defineQuery({
  description: "Read one post.",
  name: "get_post",
  run: (_db, input) => {
    received.push(input)
    return { id: input.id, title: "Draft" }
  },
  schema: idSchema,
})

export const listPostsQuery = defineQuery({
  description: "List posts.",
  name: "list_posts",
  paged: true,
  run: (_db, input) => {
    received.push(input)
    return { hasMore: false, items: [], total: 0 }
  },
  schema: z
    .object({ status: z.enum(["draft", "published"]).optional() })
    .strict(),
})

export const getHiddenPostQuery = defineQuery({
  description: "Read a post the user can't see.",
  name: "get_hidden_post",
  run: () => {
    throw new Error("No post 9 for this user")
  },
  schema: z.object({}),
})

// A schema whose check throws instead of reporting an issue: a refinement
// that looks something up and fails, say.
export const getCheckedPostQuery = defineQuery({
  description: "Read a post after a check that fails.",
  name: "get_checked_post",
  run: () => {
    received.push("ran")
    return null
  },
  schema: z.object({}).superRefine(() => {
    throw new Error("Lookup unavailable")
  }),
})

/** A query whose outputSchema leaves `body` out, and that answers `null` for 9. */
export const getNullablePostQuery = defineQuery({
  description: "Read one post, or null when the user can't see it.",
  name: "get_nullable_post",
  outputSchema: z.object({ id: z.number(), title: z.string() }).nullable(),
  run: (_db, { id }) =>
    id === 9 ? undefined : { body: "Long text", id, title: "Draft" },
  schema: z.object({ id: z.number() }),
})

/**
 * A query that returns what its outputSchema refuses, which TypeScript can't
 * see: a `Date` where the schema says `z.iso.date()`.
 */
export const getPublishedOnQuery = defineQuery({
  description: "Read the day a post was published.",
  name: "get_published_on",
  outputSchema: z.object({ id: z.number(), publishedOn: z.iso.date() }),
  run: () => ({ id: 7, publishedOn: new Date("2026-12-14T09:30:00Z") }),
  schema: z.object({}),
})

/**
 * A query whose array and tuple each return an `undefined` item, which JSON
 * sends as `null`, which they refuse. The casts stand for a looser `run`.
 */
export const getOptionalItemsQuery = defineQuery({
  description: "Read view counts.",
  name: "get_optional_items",
  outputSchema: z.object({
    pair: z.tuple([z.string(), z.number().optional()]),
    views: z.array(z.number().optional()),
  }),
  run: (_db) => ({
    pair: ["launch", undefined] as unknown as [string, number],
    views: [1, undefined] as number[],
  }),
  schema: z.object({}),
})

/**
 * A query whose outputSchema turns a string into a number, so its output is not
 * valid input for that schema.
 */
export const getViewsQuery = defineQuery({
  description: "Read a post's view count.",
  name: "get_views",
  outputSchema: z.object({ views: z.string().pipe(z.coerce.number()) }),
  run: () => ({ views: "12" }),
  schema: z.object({}),
})

// A query with `defaultFields`, with a list cut to its first row.
export const getPropertyQuery = defineQuery({
  defaultFields: ["address"],
  description: "Read a property.",
  name: "get_property",
  outputSchema: z.object({
    address: z.string(),
    debts: list({ id: z.number(), lender: z.string() }, { limit: 1 }),
    id: z.number(),
  }),
  run: (_db, { id }) => ({
    address: "Bahnhofstrasse 1",
    debts: [
      { id: 1, lender: "UBS" },
      { id: 2, lender: "ZKB" },
    ],
    id,
  }),
  schema: z.object({ id: z.number() }).strict(),
})

export const renamePostMutation = defineMutation({
  describeChange: (_db, input) => ({
    changes: [{ field: "title", from: "Draft", to: input.title }],
    entity: `Post ${input.id}`,
  }),
  description: "Rename a post.",
  name: "rename_post",
  run: (_db, input) => {
    received.push(input)
    return { renamed: input.id }
  },
  schema: z.object({ id: z.string().transform(Number), title: z.string() }),
})

/** Each post's title, which `retitlePostMutation` reads and writes. */
export const titles = new Map<number, string>()

export const retitlePostMutation = defineMutation({
  describeChange: (_db, input) => ({
    changes: [
      { field: "title", from: titles.get(input.id) ?? null, to: input.title },
    ],
    entity: `Post ${input.id}`,
  }),
  description: "Retitle a post.",
  name: "retitle_post",
  run: (_db, input) => {
    received.push(input)
    titles.set(input.id, input.title)
    return { retitled: input.id }
  },
  schema: z.object({ id: z.string().transform(Number), title: z.string() }),
})

let stamps = 0

/**
 * Like `retitlePostMutation`, but its `describeChange` computes a value on each
 * read, as a timestamp would be, and names the record with it.
 */
export const stampPostMutation = defineMutation({
  describeChange: (_db, input) => {
    stamps += 1
    return {
      changes: [
        { field: "title", from: titles.get(input.id) ?? null, to: input.title },
        { field: "stamp", from: null, to: stamps },
      ],
      entity: `Post ${input.id} (read ${stamps})`,
    }
  },
  description: "Retitle a post and stamp it.",
  name: "stamp_post",
  run: (_db, input) => {
    received.push(input)
    return { stamped: input.id }
  },
  schema: z.object({ id: z.string().transform(Number), title: z.string() }),
})

export const renameHiddenPostMutation = defineMutation({
  describeChange: () => {
    throw new Error("No post 9 for this user")
  },
  description: "Rename a post the user can't see.",
  name: "rename_hidden_post",
  run: () => {
    received.push("ran")
    return null
  },
  schema: z.object({}),
})

export const undescribedMutation = defineFormMutation({
  description: "Save a post.",
  name: "save_post",
  run: () => null,
  schema: z.object({}),
})
