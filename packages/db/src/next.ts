import type {
  AuthError,
  JwtPayload,
  SupabaseClient,
} from "@supabase/supabase-js"
import { isAuthRetryableFetchError } from "@supabase/supabase-js"
import type { AnyRelations, EmptyRelations } from "drizzle-orm"
import { cache } from "react"
import type {
  DrizzleClient,
  RlsClientConfig,
  SourceClientConfig,
} from "./clients.ts"
import { createSupabaseClient, UnauthenticatedError } from "./clients.ts"
import type {
  DefineFormMutation,
  DefineMutation,
  DefineQuery,
} from "./definitions.ts"
import {
  createDefineFormMutation,
  createDefineMutation,
  createDefineQuery,
} from "./definitions.ts"

export { SessionRevokedError, UnauthenticatedError } from "./clients.ts"
export type {
  AllowMutation,
  ChangeDescription,
  ChangeValue,
  Defined,
  DefinedFieldsQuery,
  DefinedPagedFieldsQuery,
  DefinedPagedQuery,
  DefinedQuery,
  DefineFormMutation,
  DefineMutation,
  DefineQuery,
  DefinitionContext,
  DefinitionHandler,
  DefinitionOptions,
  DefinitionSchema,
  DefinitionValue,
  DescribeChange,
  Described,
  FieldsQueryDefinition,
  FieldsRunInput,
  FormMutationDefinition,
  FormMutationOptions,
  FormMutationSchema,
  GuardedMutationHandler,
  MutationDefinition,
  MutationOptions,
  OutputSchema,
  OutputSchemaInput,
  PagedFieldsQueryDefinition,
  PagedQueryOptions,
  QueryDefinition,
  QueryOptions,
  RunResultFor,
} from "./definitions.ts"
export { MutationNotAllowedError } from "./definitions.ts"
export type {
  AskedFields,
  FieldsInput,
  FieldsKey,
  FieldsMarker,
  FieldsOutput,
  FieldsQueryExport,
  OutputByFields,
  PagedFieldsOutput,
  PagedFieldsQueryExport,
  PagedOutputByFields,
} from "./fields/caller-types.ts"
export type { RunRecord } from "./fields/output.ts"
export type { Selection } from "./fields/selection.ts"
export {
  type FieldPath,
  type FieldSchema,
  type FieldShape,
  type ListField,
  list,
  type RecordField,
  record,
} from "./fields/shape.ts"
export {
  FieldValidationError,
  type FormMutationError,
  type FormMutationResult,
  type SchemaIssue,
  toFieldName,
  toFormMutationError,
} from "./form-mutation-result.ts"
export type { Page, PageInput, PageLimits, PageOptions } from "./pages.ts"

/** The only part of a Supabase client the request context reads. */
export type ClaimsSource = { auth: Pick<SupabaseClient["auth"], "getClaims"> }

/**
 * The part of a Supabase client `getBearerContext` reads: `getClaims` checks
 * the token's signature, `getUser` confirms its session with Auth.
 */
export type SessionSource = {
  auth: Pick<SupabaseClient["auth"], "getClaims" | "getUser">
}

/**
 * A verified request: the full `getClaims()` payload, the RLS client, and who
 * acts for the user (`null` when the user acts in person).
 */
export type RequestContext<TRelations extends AnyRelations = EmptyRelations> = {
  readonly claims: JwtPayload
  readonly db: DrizzleClient<TRelations>
  readonly via: string | null
}

/**
 * A request verified from its `Authorization: Bearer` token, issued by
 * Supabase Auth's OAuth server to a registered client.
 */
export type BearerContext<TRelations extends AnyRelations = EmptyRelations> =
  RequestContext<TRelations> & {
    /** The OAuth client the token was issued to, from its signed claims. */
    readonly clientId: string
    /** The raw access token, for a protocol layer that needs it (MCP's `authInfo`). */
    readonly token: string
    readonly via: string
  }

export type BearerOptions = {
  /**
   * Builds a Supabase client that holds no session, e.g. `createClient` from
   * `@supabase/supabase-js` with `auth: { persistSession: false }`.
   */
  supabase: () => SessionSource | Promise<SessionSource>
  /**
   * Resolves the token's `client_id` to the `app.via` label its writes carry
   * ("Claude"), or `null` or `undefined` for a client you did not register.
   * Supabase accepts a `resource` parameter but keeps `aud` at
   * `authenticated`, so `client_id` is what tells your registered clients
   * apart. An empty label refuses the client too.
   */
  client: (
    clientId: string
  ) => string | null | undefined | Promise<string | null | undefined>
  /**
   * Also confirms the session with Auth (`getUser`) on every call. A revoked
   * grant ends its refresh token at once, but its last access token still
   * passes `getClaims` until it expires. Costs one Auth round trip per call.
   * Default `false`.
   */
  confirmSession?: boolean
  /**
   * The `app.source` of a bearer caller's transactions ("api"), when it is not
   * the cookie callers'. Default: `createRequestDb`'s `source`.
   */
  source?: string
}

export type CreateRequestDbOptions<
  TRelations extends AnyRelations = EmptyRelations,
> = Omit<SourceClientConfig<TRelations>, "connectionString"> & {
  /**
   * Builds the request's Supabase client, e.g. `createClient` from
   * `@zeno-lib/supabase/next-server` (cookie session via `next/headers`).
   */
  supabase: () => ClaimsSource | Promise<ClaimsSource>
  /**
   * Overrides `SUPABASE_DATABASE_URL`. A function is resolved per request, not
   * at import, so a build without server secrets can still import the module.
   */
  connectionString?: string | (() => string)
  /** Turns on `getBearerContext`, for callers that send a token, not cookies. */
  bearer?: BearerOptions
  /**
   * Refuses a session the server ended in every transaction of every `db`
   * this builds; see `RlsClientConfig`.
   */
  sessionRevocation?: RlsClientConfig<TRelations>["sessionRevocation"]
}

export type RequestDb<TRelations extends AnyRelations = EmptyRelations> = {
  /** Memoised per render: `{ claims, db, via: null }` for the verified caller. */
  getRequestContext: () => Promise<RequestContext<TRelations>>
  /**
   * The context of a caller that sends `Authorization: Bearer <token>`, such as
   * an MCP client. Needs the `bearer` option. Throws `UnauthenticatedError` for
   * a missing or invalid token, a token with no `sub`, a role other than
   * `authenticated` or no `client_id`, a client `bearer.client` refuses and,
   * with `confirmSession`, an ended session. Not memoised: call it once per
   * request.
   */
  getBearerContext: (request: Request) => Promise<BearerContext<TRelations>>
  /**
   * The same caller, acting through `via` ("AI assistant"): every transaction
   * of the returned `db` sets `app.via`.
   */
  withVia: <TContext extends RequestContext<TRelations>>(
    context: TContext,
    via: string
  ) => TContext
  /** The common case: just the RLS-bound client. */
  getRequestDb: () => Promise<DrizzleClient<TRelations>>
  /**
   * Builds a mutation. Export it from a module without `"use server"`, and
   * again from a `"use server"` file for the browser to call; see
   * `DefineMutation`.
   */
  defineMutation: DefineMutation<RequestContext<TRelations>>
  /**
   * Builds a query, served by a query route (`createQueryRoute` from
   * `@zeno-lib/query/query-route`) instead of a server action. Export it from a
   * module **without** `"use server"`, so the browser can run several at once.
   */
  defineQuery: DefineQuery<RequestContext<TRelations>>
  /**
   * `defineMutation` for forms: resolves to a `FormMutationResult` instead of
   * throwing on invalid input; see `DefineFormMutation`.
   */
  defineFormMutation: DefineFormMutation<RequestContext<TRelations>>
}

/**
 * Request-scoped, RLS-bound Drizzle access for Next.js. Verifies the session
 * with `getClaims()` (which checks the signature) and installs the **whole**
 * claims object, so custom claims reach `auth.jwt()` in policies. There is no
 * fallback to `anon`: a caller without a verified `sub` gets
 * `UnauthenticatedError` rather than the empty result of a policy it never
 * satisfied. So does a session made from a token issued to an OAuth client
 * (one with `client_id`), which only `getBearerContext` takes.
 *
 * `getRequestContext` is wrapped in React's `cache`, so one server render shares
 * one verification and one handle. A server action invoked from the browser
 * runs outside a render and resolves afresh on every call.
 *
 * Do not `close()` the handle: pools are shared and reference-counted.
 */
export function createRequestDb<
  TRelations extends AnyRelations = EmptyRelations,
>(options: CreateRequestDbOptions<TRelations>): RequestDb<TRelations> {
  const { bearer, connectionString, source, supabase, ...config } = options
  // The `source` each handle was built with, so a read-only client built
  // from a context keeps it whatever shape the context has by then.
  const sources = new WeakMap<object, string | undefined>()
  const sourceOf = (context: RequestContext<TRelations>) =>
    sources.has(context.db) ? sources.get(context.db) : source

  const createDb = (
    claims: JwtPayload,
    via: string | null,
    dbSource: string | undefined,
    readOnly = false
  ) => {
    const url =
      typeof connectionString === "function"
        ? connectionString()
        : connectionString
    const db = createSupabaseClient<TRelations>(claims, {
      ...config,
      ...(url === undefined ? {} : { connectionString: url }),
      ...(via === null ? {} : { via }),
      ...(readOnly ? { readOnly } : {}),
      ...(dbSource === undefined ? {} : { source: dbSource }),
    })
    sources.set(db, dbSource)
    return db
  }
  const toReadOnlyContext = <TContext extends RequestContext<TRelations>>(
    context: TContext
  ): TContext => ({
    ...context,
    db: createDb(context.claims, context.via, sourceOf(context), true),
  })

  const getRequestContext = cache(
    async (): Promise<RequestContext<TRelations>> => {
      const client = await supabase()
      const { data, error } = await client.auth.getClaims()

      if (error) {
        throw error
      }
      if (!data?.claims.sub) {
        throw new UnauthenticatedError()
      }
      // An AI app's token carries the user's full rights, and with its refresh
      // token it makes a cookie session that would reach every action. It
      // works only through `getBearerContext`.
      if (data.claims.client_id !== undefined) {
        throw new UnauthenticatedError(
          "Unauthorized: a token issued to an OAuth client works only as a bearer token"
        )
      }

      return {
        claims: data.claims,
        db: createDb(data.claims, null, source),
        via: null,
      }
    }
  )

  const getBearerContext = async (
    request: Request
  ): Promise<BearerContext<TRelations>> => {
    if (!bearer) {
      throw new Error(
        "getBearerContext needs the `bearer` option of createRequestDb"
      )
    }
    const authorization = request.headers.get("authorization") ?? ""
    const token = BEARER_SCHEME.test(authorization)
      ? authorization.replace(BEARER_SCHEME, "")
      : ""
    if (!token || WHITESPACE.test(token)) {
      throw new UnauthenticatedError(
        "Unauthorized: no bearer token on this request"
      )
    }

    const client = await bearer.supabase()
    const claims = await verifyToken(client, token)
    // `createSupabaseClient` would run any other role as `anon`.
    if (claims.role !== "authenticated") {
      throw new UnauthenticatedError(
        "Unauthorized: the token's role is not authenticated"
      )
    }
    const clientId = claims.client_id
    if (typeof clientId !== "string" || !clientId) {
      throw new UnauthenticatedError(
        "Unauthorized: the token was not issued to an OAuth client"
      )
    }
    const via = await bearer.client(clientId)
    if (!via) {
      throw new UnauthenticatedError(
        "Unauthorized: the token's OAuth client is not registered"
      )
    }
    if (bearer.confirmSession) {
      await confirmSession(client, token, claims.sub)
    }

    return {
      claims,
      clientId,
      db: createDb(claims, via, bearer.source ?? source),
      token,
      via,
    }
  }

  return {
    defineFormMutation: createDefineFormMutation(
      getRequestContext,
      toReadOnlyContext
    ),
    defineMutation: createDefineMutation(getRequestContext, toReadOnlyContext),
    defineQuery: createDefineQuery(getRequestContext, toReadOnlyContext),
    getBearerContext,
    getRequestContext,
    getRequestDb: async () => (await getRequestContext()).db,
    withVia: (context, via) => ({
      ...context,
      db: createDb(context.claims, via, sourceOf(context)),
      via,
    }),
  }
}

// RFC 6750's header form, `Bearer <token>`. The scheme is case-insensitive
// (RFC 9110), and the token has no whitespace.
const BEARER_SCHEME = /^Bearer +/iu
const WHITESPACE = /\s/u

// Auth or the JWKS could not answer, or asked to slow down: a server failure
// the caller should see as one, not a bad token that sends the client back to
// sign in.
function isServerFailure(error: AuthError): boolean {
  const status = error.status ?? 0
  return isAuthRetryableFetchError(error) || status === 429 || status >= 500
}

async function verifyToken(
  client: SessionSource,
  token: string
): Promise<JwtPayload & { sub: string }> {
  let result: Awaited<ReturnType<SessionSource["auth"]["getClaims"]>>
  try {
    result = await client.auth.getClaims(token)
  } catch (error) {
    // `getClaims` returns Auth's and the JWKS's failures, and throws only on
    // the token itself: parts that are not JSON, an `alg` it cannot verify,
    // a key that does not fit it.
    throw new UnauthenticatedError("Unauthorized: invalid bearer token", {
      cause: error,
    })
  }

  if (result.error) {
    if (isServerFailure(result.error)) {
      throw result.error
    }
    throw new UnauthenticatedError("Unauthorized: invalid bearer token", {
      cause: result.error,
    })
  }
  const claims = result.data?.claims
  if (!claims?.sub) {
    throw new UnauthenticatedError()
  }
  return claims as JwtPayload & { sub: string }
}

async function confirmSession(
  client: SessionSource,
  token: string,
  sub: string
): Promise<void> {
  const { data, error } = await client.auth.getUser(token)
  if (error) {
    if (isServerFailure(error)) {
      throw error
    }
    throw new UnauthenticatedError("Unauthorized: the session has ended", {
      cause: error,
    })
  }
  if (data.user.id !== sub) {
    throw new UnauthenticatedError("Unauthorized: the session has ended")
  }
}
