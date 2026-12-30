// What the package's unit tests share: a request context and a `defineQuery`
// bound to it, the request builders for type tests, and a schema's JSON
// Schema and check as a tool list reads them. Each test file keeps its own
// schemas.
import { createDefineQuery } from "./definitions.ts"
import { createRequestDb } from "./next.ts"

/** What a test's request resolves to. */
export const requestContext = {
  claims: { sub: "request-user" },
  db: "request-db",
}

/**
 * `defineQuery` bound to `requestContext`, with a `toReadOnlyContext` that
 * changes nothing, for the tests that are not about it.
 */
export const defineTestQuery = createDefineQuery(
  () => Promise.resolve(requestContext),
  (context) => context
)

/**
 * The request builders, for type tests: a Supabase that finds no one signed
 * in, and no database, which a builder reaches only per request.
 */
export const requestDb = createRequestDb({
  supabase: () => ({
    auth: {
      getClaims: () => Promise.resolve({ data: null, error: null }),
    },
  }),
})

type JsonSchemaObject = Record<string, unknown> & {
  properties: Record<string, unknown>
}

type StandardJsonSchema = {
  readonly "~standard": {
    readonly jsonSchema: Record<
      "input" | "output",
      (options: object) => JsonSchemaObject
    >
  }
}

/** The JSON Schema a tool list shows of `schema`'s input. */
export const inputJsonSchemaOf = (schema: unknown) =>
  (schema as StandardJsonSchema)["~standard"].jsonSchema.input({
    target: "draft-2020-12",
  })

/** The JSON Schema a tool list shows of `schema`'s output. */
export const outputJsonSchemaOf = (schema: unknown) =>
  (schema as StandardJsonSchema)["~standard"].jsonSchema.output({
    target: "draft-2020-12",
  })

/** `schema`'s Standard Schema check, which a tool list runs on each output. */
export const validateWith = (schema: unknown) => (value: unknown) =>
  Promise.resolve(
    (
      schema as {
        "~standard": { validate: (value: unknown) => unknown }
      }
    )["~standard"].validate(value)
  )
