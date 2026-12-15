import type { JwtPayload, User } from "@supabase/supabase-js"
import {
  AuthApiError,
  AuthError,
  AuthInvalidJwtError,
  AuthRetryableFetchError,
} from "@supabase/supabase-js"
import { sql } from "drizzle-orm"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { FieldValidationError } from "./action-result.ts"
import type { ActionContext } from "./define-action.ts"
import {
  createDefineAction as bindAction,
  createDefineFormAction as bindFormAction,
  createDefineQuery as bindQuery,
} from "./define-action.ts"
import type { BearerOptions, ClaimsSource, SessionSource } from "./next.ts"
import { createRequestDb, UnauthenticatedError } from "./next.ts"

// No database: the RLS client factory is replaced by a stub that returns a
// marker object, so nothing here builds a pool or opens a connection. What
// that client does with the claims is covered by test/rls.integration.test.ts.
const { createSupabaseClientMock } = vi.hoisted(() => ({
  createSupabaseClientMock: vi.fn((receivedClaims: unknown) => ({
    claims: receivedClaims,
    fake: true,
  })),
}))

// Only the factory is stubbed: the error classes `next.ts` re-exports live in
// the same module, and importing it opens no connection.
vi.mock("./clients.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./clients.ts")>()),
  createSupabaseClient: createSupabaseClientMock,
}))

const claims: JwtPayload = {
  aal: "aal1",
  aud: "authenticated",
  exp: 0,
  iat: 0,
  iss: "test",
  role: "authenticated",
  roles: ["admin"],
  session_id: "session",
  sub: "11111111-1111-1111-1111-111111111111",
}

type GetClaimsResult = Awaited<ReturnType<ClaimsSource["auth"]["getClaims"]>>

function getClaimsResult(
  payload: JwtPayload | null,
  error: AuthError | null
): GetClaimsResult {
  if (payload) {
    return {
      data: {
        claims: payload,
        header: { alg: "HS256", kid: "test", typ: "JWT" },
        signature: new Uint8Array(),
      },
      error: null,
    }
  }
  return error ? { data: null, error } : { data: null, error: null }
}

function supabaseReturning(result: GetClaimsResult): () => ClaimsSource {
  return () => ({ auth: { getClaims: () => Promise.resolve(result) } })
}

beforeEach(() => {
  createSupabaseClientMock.mockClear()
})

// The builders with a read-only twin that changes nothing, for the tests that
// are not about it.
const asIs = <TContext>(context: TContext) => context
const createDefineAction = <TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>
) => bindAction(getContext, asIs)
const createDefineFormAction = <TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>
) => bindFormAction(getContext, asIs)
const createDefineQuery = <TContext extends ActionContext<unknown>>(
  getContext: () => Promise<TContext>
) => bindQuery(getContext, asIs)

describe("defineAction", () => {
  const schema = z.object({ id: z.number().int().positive() }).strict()

  it("parses the input, then calls the handler with db, parsed input and context", async () => {
    const context = { claims: { sub: "user-1" }, db: { name: "db" } }
    const getContext = vi.fn(() => Promise.resolve(context))
    const handler = vi.fn((db: { name: string }, input: { id: number }) =>
      Promise.resolve(`${db.name}:${input.id}`)
    )

    const action = createDefineAction(getContext)(schema, handler)

    await expect(action({ id: 7 })).resolves.toBe("db:7")
    expect(handler).toHaveBeenCalledWith(context.db, { id: 7 }, context)
  })

  it("resolves to null when the handler resolves to undefined", async () => {
    const action = createDefineAction(() => Promise.resolve({ db: {} }))(
      schema,
      () => Promise.resolve(undefined)
    )

    await expect(action({ id: 1 })).resolves.toBeNull()
  })

  it("keeps a falsy result other than undefined", async () => {
    const define = createDefineAction(() => Promise.resolve({ db: {} }))

    await expect(define(schema, () => 0)({ id: 1 })).resolves.toBe(0)
    await expect(define(schema, () => false)({ id: 1 })).resolves.toBe(false)
    await expect(define(schema, () => "")({ id: 1 })).resolves.toBe("")
  })

  it("hands the handler the claims for authorship", async () => {
    const context = { claims: { sub: "user-1" }, db: {} }
    const action = createDefineAction(() => Promise.resolve(context))(
      schema,
      (_db, input, { claims: { sub } }) => ({ createdBy: sub, ...input })
    )

    await expect(action({ id: 1 })).resolves.toEqual({
      createdBy: "user-1",
      id: 1,
    })
  })

  it("rejects invalid input before resolving the context or calling the handler", async () => {
    const getContext = vi.fn(() => Promise.resolve({ db: {} }))
    const handler = vi.fn()
    const action = createDefineAction(getContext)(schema, handler)

    await expect(action({ id: -1 })).rejects.toBeInstanceOf(z.ZodError)
    expect(getContext).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
  })

  it("propagates a context failure without calling the handler", async () => {
    const handler = vi.fn()
    const action = createDefineAction(() =>
      Promise.reject(new UnauthenticatedError())
    )(schema, handler)

    await expect(action({ id: 1 })).rejects.toBeInstanceOf(UnauthenticatedError)
    expect(handler).not.toHaveBeenCalled()
  })
})

describe("defineFormAction", () => {
  const schema = z.object({
    owners: z.array(
      z.object({ percentage: z.number().max(100, "At most 100") })
    ),
  })
  const context = { claims: { sub: "user-1" }, db: { name: "db" } }

  it("resolves to { ok: true, data } with the handler's result", async () => {
    const handler = vi.fn(
      (_db: { name: string }, input: z.output<typeof schema>) =>
        Promise.resolve(input.owners.length)
    )
    const action = createDefineFormAction(() => Promise.resolve(context))(
      schema,
      handler
    )

    await expect(action({ owners: [{ percentage: 50 }] })).resolves.toEqual({
      data: 1,
      ok: true,
    })
    expect(handler).toHaveBeenCalledWith(
      context.db,
      { owners: [{ percentage: 50 }] },
      context
    )
  })

  it("returns schema issues keyed by field name, before resolving the context", async () => {
    const getContext = vi.fn(() => Promise.resolve(context))
    const handler = vi.fn()
    const action = createDefineFormAction(getContext)(schema, handler)

    await expect(
      action({ owners: [{ percentage: 10 }, { percentage: 150 }] })
    ).resolves.toEqual({
      error: {
        fieldErrors: { "owners[1].percentage": ["At most 100"] },
        formErrors: [],
      },
      ok: false,
    })
    expect(getContext).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
  })

  it("returns a FieldValidationError thrown by the handler in the same shape", async () => {
    const action = createDefineFormAction(() => Promise.resolve(context))(
      schema,
      () => {
        throw new FieldValidationError(
          { "owners[0].percentage": "Already allocated" },
          { formErrors: "Record is locked" }
        )
      }
    )

    await expect(action({ owners: [{ percentage: 1 }] })).resolves.toEqual({
      error: {
        fieldErrors: { "owners[0].percentage": ["Already allocated"] },
        formErrors: ["Record is locked"],
      },
      ok: false,
    })
  })

  it("keeps a failure that is not a validation error throwing", async () => {
    const boom = new Error("connection reset")
    const action = createDefineFormAction(() => Promise.resolve(context))(
      schema,
      () => Promise.reject(boom)
    )

    await expect(action({ owners: [] })).rejects.toBe(boom)
  })

  it("keeps a context failure throwing", async () => {
    const handler = vi.fn()
    const action = createDefineFormAction(() =>
      Promise.reject(new UnauthenticatedError())
    )(schema, handler)

    await expect(action({ owners: [] })).rejects.toBeInstanceOf(
      UnauthenticatedError
    )
    expect(handler).not.toHaveBeenCalled()
  })

  it("returns a result that survives a JSON round trip unchanged", async () => {
    const action = createDefineFormAction(() => Promise.resolve(context))(
      schema,
      () => ({ id: 1 })
    )
    const failure = await action({ owners: [{ percentage: 101 }] })
    const success = await action({ owners: [] })

    expect(JSON.parse(JSON.stringify(failure))).toEqual(failure)
    expect(JSON.parse(JSON.stringify(success))).toEqual(success)
  })
})

describe("createRequestDb", () => {
  it("builds the RLS client from the whole verified claims object", async () => {
    const { getRequestContext, getRequestDb } = createRequestDb({
      connectionString: () => "postgresql://lazy",
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })

    const context = await getRequestContext()

    expect(context.claims).toBe(claims)
    expect(createSupabaseClientMock).toHaveBeenCalledWith(claims, {
      connectionString: "postgresql://lazy",
    })
    await expect(getRequestDb()).resolves.toEqual({ claims, fake: true })
  })

  it("passes sessionRevocation to the RLS client", async () => {
    const sessionRevocation = () => sql<string | null>`null`
    const { getRequestContext } = createRequestDb({
      sessionRevocation,
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })

    await getRequestContext()

    expect(createSupabaseClientMock).toHaveBeenCalledWith(claims, {
      sessionRevocation,
    })
  })

  it("refuses a session made from an OAuth client's token", async () => {
    const { getRequestDb } = createRequestDb({
      supabase: supabaseReturning(
        getClaimsResult({ ...claims, client_id: "client-1" }, null)
      ),
    })

    const error = await getRequestDb().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(UnauthenticatedError)
    expect(createSupabaseClientMock).not.toHaveBeenCalled()
  })

  it("throws UnauthenticatedError when there is no session", async () => {
    const { getRequestDb } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(null, null)),
    })

    const error = await getRequestDb().catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(UnauthenticatedError)
    expect(error).toHaveProperty("name", "UnauthenticatedError")
    expect(createSupabaseClientMock).not.toHaveBeenCalled()
  })

  it("throws UnauthenticatedError for claims without a subject", async () => {
    const { getRequestDb } = createRequestDb({
      supabase: supabaseReturning(
        getClaimsResult({ ...claims, sub: "" }, null)
      ),
    })

    await expect(getRequestDb()).rejects.toBeInstanceOf(UnauthenticatedError)
  })

  it("rethrows a getClaims error as is", async () => {
    const failure = new AuthError("jwks unreachable")
    const { getRequestDb } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(null, failure)),
    })

    await expect(getRequestDb()).rejects.toBe(failure)
  })

  it("binds defineAction to the request context", async () => {
    const { defineAction } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })
    const action = defineAction(z.string(), (db, input, context) => ({
      db,
      input,
      sub: context.claims.sub,
    }))

    await expect(action("hello")).resolves.toEqual({
      db: { claims, fake: true },
      input: "hello",
      sub: claims.sub,
    })
  })

  it("binds defineFormAction to the request context", async () => {
    const { defineFormAction } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })
    const action = defineFormAction(z.string(), (_db, input, context) => ({
      input,
      sub: context.claims.sub,
    }))

    await expect(action("hello")).resolves.toEqual({
      data: { input: "hello", sub: claims.sub },
      ok: true,
    })
  })
})

describe("createRequestDb's read-only twin", () => {
  it("builds a query's object form on a read-only client, and a write's on a writable one", async () => {
    const { defineAction, defineQuery } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })
    const options = {
      description: "Touch a row.",
      name: "touch_row",
      run: () => null,
      schema: z.string(),
    }

    await defineQuery(options)("a")
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {
      readOnly: true,
    })
    await defineAction(options)("a")
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {})
  })
})

describe("the object form", () => {
  const schema = z.object({ id: z.number().int().positive() }).strict()
  const requestContext = { claims: { sub: "request-user" }, db: "request-db" }

  it("returns the same action, with its definition on a key a spread never copies", async () => {
    const action = createDefineQuery(() => Promise.resolve(requestContext))({
      description: "Read one row.",
      name: "get_row",
      run: (db, input) => `${db}:${input.id}`,
      schema,
    })

    await expect(action({ id: 3 })).resolves.toBe("request-db:3")
    expect(action.definition).toMatchObject({
      description: "Read one row.",
      kind: "query",
      name: "get_row",
      readOnly: true,
    })
    expect(Object.keys(action)).toEqual([])
    expect(() => {
      ;(action as { definition: unknown }).definition = {}
    }).toThrow(TypeError)
  })

  it("marks every write as not read-only, so it always needs approval", () => {
    const getContext = () => Promise.resolve(requestContext)
    const options = {
      description: "Write one row.",
      name: "write_row",
      run: () => null,
      schema,
    }

    expect(createDefineAction(getContext)(options).definition).toMatchObject({
      kind: "action",
      readOnly: false,
    })
    expect(
      createDefineFormAction(getContext)(options).definition
    ).toMatchObject({ kind: "formAction", readOnly: false })
  })

  it("invoke runs as the context passed in, never the request's", async () => {
    const getContext = vi.fn(() => Promise.resolve(requestContext))
    const handler = vi.fn(() => undefined)
    const action = createDefineAction(getContext)({
      description: "Write one row.",
      name: "write_row",
      run: handler,
      schema,
    })
    const agentContext = { claims: { sub: "agent-user" }, db: "agent-db" }

    await expect(
      action.definition.invoke({ id: 1 }, agentContext)
    ).resolves.toBeNull()
    expect(handler).toHaveBeenCalledWith("agent-db", { id: 1 }, agentContext)
    expect(getContext).not.toHaveBeenCalled()
  })

  it("invoke parses before it runs", async () => {
    const handler = vi.fn()
    const action = createDefineAction(() => Promise.resolve(requestContext))({
      description: "Write one row.",
      name: "write_row",
      run: handler,
      schema,
    })

    await expect(
      action.definition.invoke({ id: -1 }, requestContext)
    ).rejects.toBeInstanceOf(z.ZodError)
    expect(handler).not.toHaveBeenCalled()
  })

  it("a form action's invoke returns its failures as an ActionResult", async () => {
    const action = createDefineFormAction(() =>
      Promise.resolve(requestContext)
    )({
      description: "Write one row.",
      name: "write_row",
      run: () => {
        throw new FieldValidationError({ id: "Taken" })
      },
      schema,
    })

    await expect(
      action.definition.invoke({ id: 1 }, requestContext)
    ).resolves.toEqual({
      error: { fieldErrors: { id: ["Taken"] }, formErrors: [] },
      ok: false,
    })
  })

  it("runs a query's object form, export and invoke, on the read-only twin", async () => {
    const readOnly = vi.fn((context: typeof requestContext) => ({
      ...context,
      db: `read-only ${context.db}`,
    }))
    const define = bindQuery(() => Promise.resolve(requestContext), readOnly)
    const query = define({
      description: "Read one row.",
      name: "get_row",
      run: (db, input) => `${db}:${input.id}`,
      schema,
    })

    await expect(query({ id: 1 })).resolves.toBe("read-only request-db:1")
    await expect(
      query.definition.invoke({ id: 2 }, requestContext)
    ).resolves.toBe("read-only request-db:2")
    await expect(
      define(schema, (db, input) => `${db}:${input.id}`)({ id: 3 })
    ).resolves.toBe("request-db:3")
  })

  it("describe parses the input, then reads the change on the read-only twin", async () => {
    const describeChange = vi.fn((db: string, input: { id: number }) => ({
      changes: [{ field: "status", from: "open", to: "closed" }],
      entity: `${db} row ${input.id}`,
    }))
    const action = bindAction(
      () => Promise.resolve(requestContext),
      (context) => ({ ...context, db: "read-only-db" })
    )({
      describeChange,
      description: "Close one row.",
      name: "close_row",
      run: () => null,
      schema,
    })

    await expect(
      action.definition.describe({ id: 4 }, requestContext)
    ).resolves.toMatchObject({ entity: "read-only-db row 4" })
    await expect(
      action.definition.describe({ id: -1 }, requestContext)
    ).rejects.toBeInstanceOf(z.ZodError)
    expect(describeChange).toHaveBeenCalledTimes(1)
  })

  it("describe resolves to null for a write without describeChange", async () => {
    const action = createDefineAction(() => Promise.resolve(requestContext))({
      description: "Write one row.",
      name: "write_row",
      run: () => null,
      schema,
    })

    await expect(
      action.definition.describe({ id: 1 }, requestContext)
    ).resolves.toBeNull()
  })

  it("a form action's describe throws a FieldValidationError for refused input", async () => {
    const describeChange = vi.fn(() => ({ changes: [], entity: "row" }))
    const action = createDefineFormAction(() =>
      Promise.resolve(requestContext)
    )({
      describeChange,
      description: "Write one row.",
      name: "write_row",
      run: () => null,
      schema,
    })

    await expect(
      action.definition.describe({ id: "one" }, requestContext)
    ).rejects.toBeInstanceOf(FieldValidationError)
    expect(describeChange).not.toHaveBeenCalled()
  })

  it.each(["list rows", "", "x".repeat(65), "liste_dossiers_é"])(
    "rejects %j, which a tool list could not use",
    (name) => {
      expect(() =>
        createDefineQuery(() => Promise.resolve(requestContext))({
          description: "Read rows.",
          name,
          run: () => null,
          schema,
        })
      ).toThrow(TypeError)
    }
  )
})

describe("a paged query", () => {
  const requestContext = { claims: { sub: "request-user" }, db: "request-db" }
  // Strict, so a test fails if `paged` doesn't add `limit` and `offset` to it.
  const filters = z
    .object({ status: z.enum(["open", "done"]).optional() })
    .strict()
  const definePaged = (paged: true | { maxLimit: number }) =>
    createDefineQuery(() => Promise.resolve(requestContext))({
      description: "List rows.",
      name: "list_rows",
      paged,
      run: (_db, input) => ({ hasMore: false, items: [input], total: 1 }),
      schema: filters,
    })
  // A paged query's options but its schema, for a test that brings its own.
  const pagedOptions = {
    description: "List rows.",
    name: "list_rows",
    paged: true as const,
    run: (_db: unknown, input: object) => ({
      hasMore: false,
      items: [input],
      total: 1,
    }),
  }

  it("hands run the parsed filters with limit and offset, defaulted", async () => {
    const query = definePaged({ maxLimit: 10 })

    await expect(query({ status: "open" })).resolves.toMatchObject({
      items: [{ limit: 10, offset: 0, status: "open" }],
    })
    // A model often sends `null` for an argument it leaves out.
    await expect(
      query.definition.invoke(
        { limit: null, offset: null } as never,
        requestContext
      )
    ).resolves.toMatchObject({ items: [{ limit: 10, offset: 0 }] })
    await expect(
      query.definition.invoke({ limit: 5, offset: 10 }, requestContext)
    ).resolves.toMatchObject({ items: [{ limit: 5, offset: 10 }] })
    expect(query.definition.paged.maxLimit).toBe(10)
    expect(query.definition.description).toContain("at most 10")
  })

  it("refuses a limit or an offset out of bounds before it runs, with a ZodError that names it", async () => {
    const query = definePaged({ maxLimit: 10 })
    // A bad limit fails as the rest of the input does, naming it.
    const refusal = (input: object) =>
      query(input).then(
        () => undefined,
        (error: unknown) => error
      )

    await Promise.all(
      (
        [
          [{ limit: 11 }, "limit"],
          [{ limit: 1.5 }, "limit"],
          [{ offset: -1 }, "offset"],
          [{ offset: 10_001 }, "offset"],
        ] as const
      ).map(async ([input, path]) => {
        const refused = await refusal(input)
        expect(refused).toBeInstanceOf(z.ZodError)
        expect(refused).toMatchObject({
          issues: [expect.objectContaining({ path: [path] })],
        })
      })
    )
    await expect(query({ status: "lost" } as never)).rejects.toBeInstanceOf(
      z.ZodError
    )
  })

  it("runs the schema's own checks on the whole input, limit and offset with it", async () => {
    const seen: string[][] = []
    const watched = createDefineQuery(() => Promise.resolve(requestContext))({
      ...pagedOptions,
      schema: z.object({ tag: z.string().optional() }).superRefine((input) => {
        seen.push(Object.keys(input).sort())
      }),
    })

    await watched({ tag: "news" })
    expect(seen).toEqual([["limit", "offset", "tag"]])
  })

  it("answers hasMore false once the next page would start past maxOffset, keeps run's own false, and names maxOffset in its description", async () => {
    // More rows follow, as `findPage` says with 1,000 matching, unless the
    // filter says otherwise.
    const query = createDefineQuery(() => Promise.resolve(requestContext))({
      description: "List rows.",
      name: "list_rows",
      paged: { maxLimit: 50, maxOffset: 100 },
      run: (_db, { status }) => ({
        hasMore: status !== "done",
        items: [],
        total: 1000,
      }),
      schema: filters,
    })

    // The next page starts at 100, the largest offset the query takes.
    await expect(query({ limit: 50, offset: 50 })).resolves.toMatchObject({
      hasMore: true,
    })
    await expect(
      query.definition.invoke({ limit: 1, offset: 99 }, requestContext)
    ).resolves.toMatchObject({ hasMore: true })
    // It would start at 101, which the query refuses.
    await expect(query({ limit: 50, offset: 51 })).resolves.toMatchObject({
      hasMore: false,
      total: 1000,
    })
    await expect(
      query.definition.invoke({ limit: 1, offset: 100 }, requestContext)
    ).resolves.toMatchObject({ hasMore: false, total: 1000 })
    await expect(query({ offset: 101 })).rejects.toThrow("offset")
    // A page with no more rows says so wherever it is.
    await expect(
      query({ limit: 50, offset: 0, status: "done" })
    ).resolves.toMatchObject({ hasMore: false })
    expect(query.definition.description).toContain("100")
  })

  it("tells a model to narrow its other arguments past maxOffset only when it has some, and that the rest can't be reached when it has none", () => {
    const define = createDefineQuery(() => Promise.resolve(requestContext))
    const filtered = definePaged(true).definition.description
    const unfiltered = define({ ...pagedOptions, schema: z.object({}) })
      .definition.description

    expect(filtered).toContain(
      "narrow the other arguments where they filter the rows, and start again at offset 0"
    )
    expect(unfiltered).not.toContain("narrow")
    expect(unfiltered).toContain("can't be reached")
  })

  it("describes limit and offset to a tool list", () => {
    const standard = definePaged({ maxLimit: 10 }).definition.schema[
      "~standard"
    ] as {
      jsonSchema: { input: (options: { target: string }) => unknown }
    }

    expect(
      standard.jsonSchema.input({ target: "draft-2020-12" })
    ).toMatchObject({
      additionalProperties: false,
      properties: {
        limit: { default: 10, maximum: 10, minimum: 1, type: "integer" },
        offset: { default: 0, minimum: 0, type: "integer" },
        status: { enum: ["open", "done"] },
      },
      type: "object",
    })
  })

  it("leaves limit and offset out of the keys a tool's input requires", () => {
    const { schema } = createDefineQuery(() => Promise.resolve(requestContext))(
      { ...pagedOptions, schema: z.object({ authorId: z.number() }) }
    ).definition
    const standard = schema["~standard"] as {
      jsonSchema: { input: (options: { target: string }) => object }
    }

    for (const target of ["draft-07", "draft-2020-12"]) {
      expect(standard.jsonSchema.input({ target })).toHaveProperty("required", [
        "authorId",
      ])
    }
  })

  it("refuses a schema that takes limit or offset itself, and bounds that cross", () => {
    const define = createDefineQuery(() => Promise.resolve(requestContext))
    const options = {
      description: "List rows.",
      name: "list_rows",
      run: () => ({ hasMore: false, items: [], total: 0 }),
    }

    expect(() =>
      define({
        ...options,
        paged: true,
        schema: z.object({ limit: z.number() }),
      } as never)
    ).toThrow(
      `"list_rows": paged adds limit and offset to its schema, which can't hold them already`
    )
    expect(() =>
      define({
        ...options,
        paged: true,
        schema: z.object({ offset: z.number() }),
      } as never)
    ).toThrow("paged adds limit and offset")
    expect(() =>
      define({
        ...options,
        paged: { defaultLimit: 60 },
        schema: filters,
      })
    ).toThrow(RangeError)
  })

  it("puts an item's outputSchema in the page's items, beside total and hasMore, and drops the keys neither lists", async () => {
    const { outputSchema } = createDefineQuery(() =>
      Promise.resolve(requestContext)
    )({
      description: "List rows.",
      name: "list_rows",
      outputSchema: z.object({ name: z.string() }),
      paged: true,
      run: () => ({ hasMore: false, items: [], total: 0 }),
      schema: filters,
    }).definition
    const standard = outputSchema?.["~standard"] as unknown as {
      jsonSchema: { output: (options: { target: string }) => unknown }
      validate: (value: unknown) => unknown
    }

    expect(
      standard.jsonSchema.output({ target: "draft-2020-12" })
    ).toMatchObject({
      additionalProperties: false,
      properties: {
        hasMore: { type: "boolean" },
        items: {
          items: { properties: { name: { type: "string" } } },
          type: "array",
        },
        total: { minimum: 0, type: "integer" },
      },
      required: ["hasMore", "items", "total"],
    })
    expect(
      await standard.validate({
        extra: true,
        hasMore: false,
        items: [{ name: "Root", parent: "dropped" }],
        total: 1,
      })
    ).toEqual({
      value: { hasMore: false, items: [{ name: "Root" }], total: 1 },
    })
  })

  it("can be called on a screen with a schema JSON Schema can't express", async () => {
    const define = createDefineQuery(() => Promise.resolve(requestContext))
    const byDate = define({
      ...pagedOptions,
      schema: z.object({ before: z.date().optional() }),
    })

    await expect(byDate({ before: new Date(0) })).resolves.toMatchObject({
      items: [{ limit: 20 }],
    })
  })

  it("describes a paged query's schema to a tool list with limit and offset, keeping its description", () => {
    const define = createDefineQuery(() => Promise.resolve(requestContext))
    const named = define({
      ...pagedOptions,
      schema: z.object({ status: z.string() }).describe("Which posts to list"),
    })

    expect(
      (
        named.definition.schema as unknown as {
          "~standard": { jsonSchema: { input: (o: object) => unknown } }
        }
      )["~standard"].jsonSchema.input({ target: "draft-2020-12" })
    ).toMatchObject({
      description: "Which posts to list",
      properties: { limit: {}, offset: {}, status: { type: "string" } },
      type: "object",
    })
  })
})

describe("getBearerContext", () => {
  const oauthClaims: JwtPayload = { ...claims, client_id: "client-1" }

  function bearerRequest(authorization?: string): Request {
    return new Request("https://app.test/mcp", {
      headers: authorization ? { authorization } : {},
    })
  }

  function sessionReturning(
    result: GetClaimsResult,
    user: Partial<User> | AuthError = { id: claims.sub }
  ) {
    const getUser = vi.fn(() =>
      Promise.resolve(
        user instanceof AuthError
          ? { data: { user: null }, error: user }
          : { data: { user: user as User }, error: null }
      )
    )
    const source = {
      auth: { getClaims: () => Promise.resolve(result), getUser },
    } as unknown as SessionSource
    return { getUser, supabase: () => source }
  }

  function bearerDb(bearer: Partial<BearerOptions> = {}) {
    return createRequestDb({
      bearer: {
        client: (clientId) => (clientId === "client-1" ? "Agent" : null),
        supabase: sessionReturning(getClaimsResult(oauthClaims, null)).supabase,
        ...bearer,
      },
      supabase: supabaseReturning(getClaimsResult(null, null)),
    })
  }

  it("verifies the token, then builds the RLS client with the client's via", async () => {
    const client = vi.fn(() => "Agent")
    const { getBearerContext } = bearerDb({ client })

    const context = await getBearerContext(bearerRequest("Bearer token-1"))

    expect(context).toMatchObject({
      claims: oauthClaims,
      clientId: "client-1",
      token: "token-1",
      via: "Agent",
    })
    expect(client).toHaveBeenCalledWith("client-1")
    expect(createSupabaseClientMock).toHaveBeenCalledWith(oauthClaims, {
      via: "Agent",
    })
  })

  it.each([
    { authorization: undefined, name: "no Authorization header" },
    { authorization: "Basic dXNlcjpwYXNz", name: "another scheme" },
    { authorization: "Bearer ", name: "an empty token" },
  ])("refuses $name", async ({ authorization }) => {
    const { getBearerContext } = bearerDb()

    await expect(
      getBearerContext(bearerRequest(authorization))
    ).rejects.toBeInstanceOf(UnauthenticatedError)
  })

  it.each([
    {
      name: "a token that fails verification",
      result: getClaimsResult(null, new AuthInvalidJwtError("jwt expired")),
    },
    {
      name: "a token Auth rejects",
      result: getClaimsResult(
        null,
        new AuthApiError("invalid JWT", 403, "bad_jwt")
      ),
    },
    {
      name: "claims without a subject",
      result: getClaimsResult({ ...oauthClaims, sub: "" }, null),
    },
    {
      name: "a role other than authenticated, which would run as anon",
      result: getClaimsResult({ ...oauthClaims, role: "staff" }, null),
    },
    {
      name: "a token not issued to an OAuth client",
      result: getClaimsResult(claims, null),
    },
    {
      name: "a client that is not registered",
      result: getClaimsResult({ ...oauthClaims, client_id: "other" }, null),
    },
  ])("refuses $name without building a client", async ({ result }) => {
    const { getBearerContext } = bearerDb({
      supabase: sessionReturning(result).supabase,
    })

    await expect(
      getBearerContext(bearerRequest("Bearer token-1"))
    ).rejects.toBeInstanceOf(UnauthenticatedError)
    expect(createSupabaseClientMock).not.toHaveBeenCalled()
  })

  it("refuses a client the lookup does not know, even as undefined", async () => {
    const labels: Record<string, string> = { "client-2": "Agent" }
    const { getBearerContext } = bearerDb({ client: (id) => labels[id] })

    await expect(
      getBearerContext(bearerRequest("Bearer token-1"))
    ).rejects.toBeInstanceOf(UnauthenticatedError)
    expect(createSupabaseClientMock).not.toHaveBeenCalled()
  })

  it.each([
    {
      error: new SyntaxError("Unexpected token"),
      name: "parts that are not JSON",
    },
    {
      error: new TypeError("Cannot read properties of null"),
      name: "a null header",
    },
    { error: new Error("Invalid alg claim"), name: "an alg it cannot verify" },
  ])("refuses a token getClaims throws on: $name", async ({ error }) => {
    const source = {
      auth: { getClaims: () => Promise.reject(error) },
    } as unknown as SessionSource
    const { getBearerContext } = bearerDb({ supabase: () => source })

    await expect(
      getBearerContext(bearerRequest("Bearer bnVsbA.e30.AA"))
    ).rejects.toBeInstanceOf(UnauthenticatedError)
  })

  it.each([
    {
      failure: new AuthRetryableFetchError("fetch failed", 0),
      name: "unreachable",
    },
    {
      failure: new AuthApiError(
        "Too many requests",
        429,
        "over_request_rate_limit"
      ),
      name: "rate limiting",
    },
  ])(
    "rethrows Auth $name, which is not the token's fault",
    async ({ failure }) => {
      const { getBearerContext } = bearerDb({
        supabase: sessionReturning(getClaimsResult(null, failure)).supabase,
      })

      await expect(
        getBearerContext(bearerRequest("Bearer token-1"))
      ).rejects.toBe(failure)
    }
  )

  it("with confirmSession, refuses a token whose session has ended", async () => {
    const { getUser, supabase } = sessionReturning(
      getClaimsResult(oauthClaims, null),
      new AuthApiError("Session not found", 403, "session_not_found")
    )
    const { getBearerContext } = bearerDb({ confirmSession: true, supabase })

    const error = await getBearerContext(bearerRequest("Bearer token-1")).catch(
      (caught: unknown) => caught
    )

    expect(error).toBeInstanceOf(UnauthenticatedError)
    expect(error).toHaveProperty("cause.code", "session_not_found")
    expect(getUser).toHaveBeenCalledWith("token-1")
  })

  it("with confirmSession, refuses a session that belongs to someone else", async () => {
    const { getBearerContext } = bearerDb({
      confirmSession: true,
      supabase: sessionReturning(getClaimsResult(oauthClaims, null), {
        id: "someone-else",
      }).supabase,
    })

    await expect(
      getBearerContext(bearerRequest("Bearer token-1"))
    ).rejects.toBeInstanceOf(UnauthenticatedError)
  })

  it("does not ask Auth for the session unless told to", async () => {
    const { getUser, supabase } = sessionReturning(
      getClaimsResult(oauthClaims, null)
    )
    const { getBearerContext } = bearerDb({ supabase })

    await getBearerContext(bearerRequest("Bearer token-1"))

    expect(getUser).not.toHaveBeenCalled()
  })

  it("throws a configuration error without the bearer option", async () => {
    const { getBearerContext } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })

    const error = await getBearerContext(bearerRequest("Bearer token-1")).catch(
      (caught: unknown) => caught
    )

    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(UnauthenticatedError)
  })
})

describe("withVia", () => {
  it("keeps the caller and rebuilds the RLS client with the via marker", async () => {
    const { getRequestContext, withVia } = createRequestDb({
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })
    const context = await getRequestContext()

    const assisted = withVia(context, "Assistant")

    expect(context.via).toBeNull()
    expect(assisted).toMatchObject({ claims, via: "Assistant" })
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {
      via: "Assistant",
    })
  })
})

describe("source", () => {
  const rowOptions = {
    description: "Read a row.",
    name: "get_row",
    run: () => null,
    schema: z.string(),
  }

  it("labels a cookie caller's client, its read-only twin and withVia's with createRequestDb's source", async () => {
    const { defineQuery, getRequestContext, withVia } = createRequestDb({
      bearer: {
        client: () => "Agent",
        source: "api",
        supabase: () => ({}) as SessionSource,
      },
      source: "web",
      supabase: supabaseReturning(getClaimsResult(claims, null)),
    })
    const context = await getRequestContext()
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {
      source: "web",
    })

    await defineQuery(rowOptions)("a")
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {
      readOnly: true,
      source: "web",
    })
    withVia(context, "Assistant")
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(claims, {
      source: "web",
      via: "Assistant",
    })
  })

  it("labels a bearer caller's client, and its read-only twin, with bearer.source", async () => {
    const oauthClaims: JwtPayload = { ...claims, client_id: "client-1" }
    const tokenSource = {
      auth: {
        getClaims: () => Promise.resolve(getClaimsResult(oauthClaims, null)),
      },
    } as unknown as SessionSource
    const { defineQuery, getBearerContext } = createRequestDb({
      bearer: {
        client: () => "Agent",
        source: "api",
        supabase: () => tokenSource,
      },
      source: "web",
      supabase: supabaseReturning(getClaimsResult(null, null)),
    })
    const request = new Request("https://app.test/mcp", {
      headers: { authorization: "Bearer token-1" },
    })

    const context = await getBearerContext(request)
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(oauthClaims, {
      source: "api",
      via: "Agent",
    })
    await defineQuery(rowOptions).definition.invoke("a", context)
    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(oauthClaims, {
      readOnly: true,
      source: "api",
      via: "Agent",
    })
  })

  it("keeps a bearer caller's source on a context rebuilt without its clientId", async () => {
    const oauthClaims: JwtPayload = { ...claims, client_id: "client-1" }
    const { getBearerContext, withVia } = createRequestDb({
      bearer: {
        client: () => "Agent",
        source: "api",
        supabase: () =>
          ({
            auth: {
              getClaims: () =>
                Promise.resolve(getClaimsResult(oauthClaims, null)),
            },
          }) as unknown as SessionSource,
      },
      source: "web",
      supabase: supabaseReturning(getClaimsResult(null, null)),
    })
    const {
      claims: bearerClaims,
      db,
      via,
    } = await getBearerContext(
      new Request("https://app.test/mcp", {
        headers: { authorization: "Bearer token-1" },
      })
    )

    withVia({ claims: bearerClaims, db, via }, "Assistant")

    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(oauthClaims, {
      source: "api",
      via: "Assistant",
    })
  })

  it("labels a bearer caller with createRequestDb's source when bearer sets none", async () => {
    const oauthClaims: JwtPayload = { ...claims, client_id: "client-1" }
    const { getBearerContext } = createRequestDb({
      bearer: {
        client: () => "Agent",
        supabase: () =>
          ({
            auth: {
              getClaims: () =>
                Promise.resolve(getClaimsResult(oauthClaims, null)),
            },
          }) as unknown as SessionSource,
      },
      source: "web",
      supabase: supabaseReturning(getClaimsResult(null, null)),
    })

    await getBearerContext(
      new Request("https://app.test/mcp", {
        headers: { authorization: "Bearer token-1" },
      })
    )

    expect(createSupabaseClientMock).toHaveBeenLastCalledWith(oauthClaims, {
      source: "web",
      via: "Agent",
    })
  })
})
