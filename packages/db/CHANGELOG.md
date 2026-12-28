# @zeno-lib/db

## 0.24.0

### Minor Changes

- 113090e: `defineAction` and `defineFormAction` are now `defineMutation` and `defineFormMutation`, with no
  aliases. Their types are renamed to match: `DefineAction`, `DefineFormAction`, `ActionOptions`,
  `ActionDefinition`, `FormActionOptions`, `FormActionDefinition` and `FormActionSchema` are now
  `DefineMutation`, `DefineFormMutation`, `MutationOptions`, `MutationDefinition`,
  `FormMutationOptions`, `FormMutationDefinition` and `FormMutationSchema`. `AllowAction`,
  `GuardedActionHandler` and `ActionNotAllowedError` are now `AllowMutation`,
  `GuardedMutationHandler` and `MutationNotAllowedError`, and the error keeps its message. The types
  queries and mutations share, `ActionSchema`, `ActionContext`, `ActionHandler` and `ActionValue`,
  are now `DefinitionSchema`, `DefinitionContext`, `DefinitionHandler` and `DefinitionValue`.
  `ActionResult`, `ActionError`, `ActionIssue` and `toActionError` are now `FormMutationResult`,
  `FormMutationError`, `SchemaIssue` and `toFormMutationError`, and `FieldValidationError`'s
  `toActionError()` is now `toFormMutationError()`. `definition.kind` is `"mutation"` or
  `"formMutation"` instead of `"action"` or `"formAction"`. Keep mutations in a `mutations.ts`, and
  export the ones the browser calls again from a `"use server"` `actions.ts`, as the querying guide
  shows.

## 0.23.0

### Minor Changes

- 06cd75d: `defineAction` and `defineFormAction` take an `allow` check, run on every path before the handler.
  
  `definition.describe` now always parses its input and runs `allow`, so invalid input throws even for an action without `describeChange`, where it used to resolve `null`.

## 0.22.0

### Minor Changes

- a7ef963: The `drizzle-orm` and `drizzle-kit` peers move to `1.0.0-rc.6`. Drizzle no longer installs
  its own decoders on the postgres-js client, so `db.execute(sql)` now returns what postgres-js
  parses by default: a `timestamptz`, `timestamp` or `date` column comes back as a `Date`, not a
  string, and loses its microseconds. Cast it to `text` in the SQL to keep the old value. Typed
  selects and relational queries are unchanged. `drizzle-orm` is now ESM only, and drops its
  query cache (`db.$cache`, `.$withCache()`) and `.concurrently()` on indexes.

## 0.21.0

### Minor Changes

- 8cbcb2d: Add `source`, a label every transaction of a client sets as `app.source`, so an audit trigger can tell which app or job wrote a row. `createRequestDb`, `createSupabaseClient`, `createAuthClient`, `createAnonClient` and `createServiceClient` take it, and `bearer.source` gives bearer callers their own. `SourceClientConfig` is the config type of the service and anon clients.

## 0.20.0

### Minor Changes

- dace792: Describe a column once, on the table. `described(builder, description)` from `@zeno-lib/db/schema` records what a column holds without changing its SQL, and `defineTableSchema` puts the description on the column's `insert`, `update` and `select` schemas, so their JSON Schema carries it, and so does a schema picked from them. `columnDescription(table, key)` from `@zeno-lib/schema` reads it back for a schema built anew around the column, such as `z.array(...)`.

## 0.19.0

### Minor Changes

- 9ad1e2b: `getRequestContext` now refuses a session whose token carries `client_id`, a token issued to an OAuth client, with `UnauthenticatedError`. Such a token carries the user's full rights, and with its refresh token it makes a valid cookie session, so whoever held it could run every server action as the user. It still works through `getBearerContext`.

## 0.18.1

### Patch Changes

- 209d75f: `defineQuery({ paged: BOUNDS, … })` with `BOUNDS` declared `as const` now types `run`'s `limit` and `offset`. TypeScript used to pick the non-paged overload for it, so the input lost both.

## 0.18.0

### Minor Changes

- 53269d9: Page a list with `findPage` and `mapPage` from `@zeno-lib/db/query`, which read one page of a relational query, relations included, with how many rows match in all (`{ items, total, hasMore }`), on any page. The object form of `defineQuery` takes `paged: true` (or `{ defaultLimit, maxLimit, maxOffset }`), which adds `limit` and `offset` to the schema and to the JSON Schema a tool list shows, checks them before `run`, and requires `run` to resolve to a `Page`.

## 0.17.0

### Minor Changes

- f37bb64: Add `sessionRevocation` to `createAuthClient`, `createSupabaseClient` and `createRequestDb`, which refuses a session the server ended with `SessionRevokedError`, and `authUserRevocation` to `@zeno-lib/db/auth` for banned and deleted users. `UnauthenticatedError` and `SessionRevokedError` are now also exported from `@zeno-lib/db`.

## 0.16.0

### Minor Changes

- 4f931ad: A write built with `describeChange` now has it in its definition's type (`Described<…>`), so a tool list can require it: `@zeno-lib/ai` refuses a write without one.

## 0.15.0

### Minor Changes

- 60b8d82: `defineQuery`, `defineAction` and `defineFormAction` take an object form, `{ name, description, schema, run }` (plus an optional `describeChange` on the two write builders), so one definition serves the UI and an agent. The export is the same function, with the definition on a non-enumerable `definition` key: its `kind`, `readOnly` (`true` only for a query), and `invoke(input, context)`, which runs it for a context you pass in with the export's exact behaviour. A query's object form runs in a read-only transaction, export and `invoke` alike, so a host can trust `readOnly` to skip approval. `describeChange(db, input, context)` returns the record and each field old → new, for an approval step to show; call it through `definition.describe(input, context)`, which parses the input first and reads on a read-only `db`. The positional forms are unchanged.
  
  `createRequestDb` takes a `bearer` option and returns `getBearerContext(request)`, for callers that send an OAuth access token from Supabase Auth's OAuth server in `Authorization: Bearer`. It verifies the token with `getClaims`, refuses a role other than `authenticated` and a token issued to no client or to a client you did not register (by `client_id`, since `aud` stays `authenticated`), and with `confirmSession` asks Auth for the session on every call, so a revoked grant stops before its last token expires. It never falls back to `anon`.
  
  Every RLS transaction now sets `app.via` in the same statement as the claims: the registered client's label for a bearer caller, or the one `withVia(context, via)` adds to a cookie caller. A trigger reads it with `nullif(current_setting('app.via', true), '')`. `RequestContext` gains `via` (`null` for a cookie caller), and `createSupabaseClient` and `createAuthClient` take `via` and `readOnly` in their config. `UnauthenticatedError` keeps the verifier's error as its `cause`.

## 0.14.0

### Minor Changes

- 745b1f4: The `drizzle-orm` and `drizzle-kit` peers move to `1.0.0-rc.5`, the tagged release that
  follows the `1.0.0-rc.5-5935859` build. Drizzle now passes `json`, `jsonb` and date
  parameters to postgres-js's own serializers, so drop any manual `JSON.stringify` around a
  JSON parameter in raw SQL. `DrizzleQueryError` no longer carries the query's parameters
  unless the client sets `paramsInErrors`. `db.execute(sql)` without a row type now returns the
  raw result, and `QueryExecutor`, which `selectFunctionPermissions` takes, asks for
  `execute(query, "objects")`: a Drizzle client or transaction still fits, but a hand-written
  executor needs the second parameter.

### Patch Changes

- 8b5653b: Lint fixes for Biome 2.6 and Ultracite 8, with no change in behavior: regular expressions
  take the `u` flag and a capture group nothing reads is gone.

## 0.13.0

### Minor Changes

- 4d9b339: `serverOwned` is now `serverManaged`, and `databaseManaged` marks a column only the database writes. A `serverManaged` column leaves the client `insert` and `update`, and `defineServerTableSchema` keeps it for the server code that sets it, as before. A `databaseManaged` column, one a trigger, a default or a database function sets, leaves both, so no input, server-side ones included, accepts a value the database would overwrite. The audit columns of `timestamps()` and `authorship()` already carry it. A column a trigger and server code both write stays `serverManaged`. Neither changes the DDL.
  
  Rename every `serverOwned(` to `serverManaged(`, then move the columns only the database writes to `databaseManaged(`.

## 0.12.0

### Minor Changes

- f85c80e: Column rules. `serverOwned(builder)` and `withRule(builder, refinement)` from `@zeno-lib/db/schema` mark a column inside `table`, `unsecureTable` or `schema(...).table`, and `defineTableSchema` reads the marks: a server-owned column leaves `insert` and `update`, and a rule applies to both. A function refinement passed in the options runs on top of the rule; a Zod schema replaces it. `select` keeps every column, without the rules. The table functions change no DDL.
  
  **Breaking:** `defineTableSchema` now leaves identity columns, `generated by default` ones included, out of `insert` and `update`. A form or action that names a row extends its schema with `select.shape.id`, which keeps the positive check.
- e0df074: Field hints. `withRule(builder, refinement, hint)` takes a hint for the form field that edits the column, and `percentage()` and `year()` give one: `{ field: "percentage", scale }` and `{ field: "year" }`. `defineTableSchema` registers it on the schema the rule returns, in a registry of its own rather than `.meta()`, so `z.toJSONSchema` leaves it out. The kit's `PercentageField` and `YearField` read it from the form's schema, through its wrappers (`.optional()`, `.nullable()`, `.describe()`, `.catch()`, `z.preprocess`), and take `min` and `max` from the schema's own `.min()` and `.max()`, so a refinement that narrows them narrows the field too.
  
  A field bound to such a column needs no `scale`, `min` or `max`. A prop passed to the field wins, and so does one from `defaultProps`: remove `scale`, `min` and `max` from the app-wide `PercentageField` and `YearField` defaults, or they override every column. `PercentageField`'s `allowNegative` now defaults to whether `min` is below 0, and `YearField` takes a negative year when `min` is below 0.
  
  `getFieldHints(field, kind)` in `@zeno-lib/forms/lib/field-hints` reads the hints for a field of your own.
  
  Update `@zeno-lib/forms` first, then re-add the `create-form` item with the shadcn CLI, or carry the change into your own `percentage-field.tsx` and `year-field.tsx`.
- 63449a6: `ownedRows(schema, { parent })` from `@zeno-lib/schema` describes the rows of a table that belong to a parent and are edited as a list, such as an order's lines. Its `row` is what a form validates each row with: the `insert` columns without the parent's, plus the `id` of a stored row. `syncRows` from `@zeno-lib/db/query` takes it in place of the table, and checks that `parent` names exactly its parent columns.
  
  `defineTableSchema` and `defineServerTableSchema` now return the `table` they derive from, beside `insert`, `select` and `update`.
- fad0e02: New column helpers in `@zeno-lib/db/schema`:
  
  - `sequentialId()`: the identity column `sequentialPrimaryId()` builds, without the primary key, for a table keyed on more columns than its id. `sequentialPrimaryId()` is now `sequentialId().primaryKey()`.
  - `percentage({ scale, min, max })`: a `numeric` read as a `number`, whose insert and update accept `0` to `1` by default. `scale: "percent"` stores 25 % as `25`, from `0` to `100`, and the bounds are options for a rate that goes negative or a ratio above 100 %.
  - `year({ min, max })`: a `smallint`, so a whole number, from `0` to `9999` by default.
  - `email()`: a `text` checked as `z.email()` checks it.
- f16e285: The audit helpers mark their own columns. `timestamps()`, `createdBy()` and `updatedBy()`, so also `authorship()` and `auditColumns()`, record that the database writes them, and `defineTableSchema` leaves them out of `insert` and `update` under any key.
  
  **Breaking:** `defineTableSchema` no longer recognises audit columns by name. A column named `createdAt`, `createdBy`, `updatedAt` or `updatedBy` that you declare yourself, with a default, is now writable. Build it with the helper, or wrap it in `serverOwned()`, to keep it out of writes.
  
  `authUserId({ defaultToCurrentUser: true })` declares an owner column: `DEFAULT auth.uid()`, marked server-owned so no client picks the owner. `serverOwned()` on an audit column is a type error, and throws.
- 2ba6985: `withRule(builder, refinement)` takes a function only, and types its parameter from the column: `withRule(numeric({ mode: "number" }), (schema) => schema.min(0))` receives a `z.ZodNumber` with no annotation, and an annotation that doesn't match the column is a type error. A Zod schema as the rule is a type error, because it would replace the `.nullable()` and `.optional()` a nullable column gets. A ruled column refuses `.array()`, in its type and at runtime: call `.array()` before `withRule`. Zod is a new optional peer dependency of `@zeno-lib/db`, imported for types only.

## 0.11.0

### Minor Changes

- 9b24763: Tests on a shared database can write rows that never commit, and assert that a
  query fails with a given SQLSTATE. `@zeno-lib/db/testing` is a new entry with
  three helpers, which throw instead of calling `expect`, so any test runner can
  use them.
  
  - `rollBackAfter(db, run)` runs `run` in a transaction that always rolls back,
    and resolves to what `run` returned. `run` gets the transaction type
    `db.transaction` hands its callback, relations included. An error it throws,
    `tx.rollback()` included, is rethrown. On a transaction, it runs in a
    savepoint.
  - `expectPostgresError(query, code)` resolves to the `PostgresError` under
    Drizzle's wrapper when the query fails with that SQLSTATE. It rejects when the
    query succeeds, when it fails with another code, and when the error didn't come
    from the server. It takes the query, or a function that starts it.
  - `expectRlsDenied(query)` is `expectPostgresError` for `insufficient_privilege`
    (`42501`), what a row-level security policy or a missing grant raises.
- 04c2a6d: Add `defineQuery` to `createRequestDb`. It wraps a read like `defineAction` does, for a module without `"use server"` whose exports a query route serves, so the browser runs a screen's reads in parallel instead of queuing them as server actions.

## 0.10.1

### Patch Changes

- 60dfa94: `syncRows` ends with the listed values when a delete trigger rewrites the rows
  it keeps, and saves a parent's thousands of rows in a few statements.
  
  - A delete trigger that rewrites the rows left, such as one that hands a removed
    member's share to the others, no longer leaves its values on a kept row whose
    listed value is the one the sync read before the removal. The sync reads the
    parent's rows again once it has removed any, and compares the listed rows with
    those. That costs one more read, only when something was removed. A change
    `remove` makes to the rows left counts the same way. A kept row that the
    removal deleted, through a cascade or a trigger, now rejects the sync instead
    of failing on its update or coming back unchanged.
  - New rows are inserted many to a statement, and removed rows deleted many to a
    statement, split to stay under the bind parameter limit: 20,000 new rows of a
    table with 10 columns take four inserts instead of 20,000. Removing rows by a
    key of several columns no longer builds an `OR` that Postgres takes seconds to
    plan past a few thousand rows. Each kept row that changed is still one update.
  - The updates now run before the inserts, so a new row can take a unique value a
    kept row gives up, wherever it sits in the list. A kept row that points at a
    new one through a foreign key now needs that key to be deferrable.

## 0.10.0

### Minor Changes

- 28370cd: A form that edits a parent with its child rows can save them in one call.
  `syncRows(db, table, { parent, rows })`, from `@zeno-lib/db/query`, makes
  `rows` the parent's whole set of rows: it removes the stored rows that left the
  list first, so a removed key can come straight back, then updates the rows still
  in it and inserts the new ones. It resolves to the saved rows in input order, so
  the form can take up the new ids.
  
  - `parent` (`{ orderId }`) scopes every read, update and removal, and is
    written onto every row, so another parent's rows are never touched. At least
    one parent value must not be `null`.
  - Rows are told apart by their `id`, or by natural key columns with `key`, where
    a `null` key part matches a stored `null`. An id the parent doesn't hold is
    inserted as a new row, keeping the id when its column has no default.
  - An update sets only the columns a row carries and changes, so an untouched
    row isn't written. Two rows with the same key reject before anything is
    written.
  - `remove` takes over from the delete, to soft-delete or unlink the removed
    rows.
  - It runs in `db.transaction`, a savepoint inside a `tx`, so a failure undoes
    only the sync's own writes.

## 0.9.1

### Patch Changes

- 316544a: Constraint violations are recognised in minified production builds.
  `toPostgresError` matched the postgres.js error by its `name`, which postgres.js
  takes from the class name, and a minifier renames the class (to `"a"`, say). So
  in a production server bundle `toPostgresError` returned `undefined`, and
  `isConstraintViolation` never matched: a unique violation you map to a friendly
  message fell through to a generic error, in production only. An error now counts
  when its `code` is a SQLSTATE and it carries the severity Postgres sends with
  every error. A Node system error (`EPIPE`) or an error postgres.js raises itself
  (`CONNECTION_CLOSED`) still doesn't match. Neither does an error that only has
  the name, so a `PostgresError` you build in a test now needs a `severity_local`
  next to its `code`; one with no `code` no longer makes `isConstraintViolation`
  throw.

## 0.9.0

### Minor Changes

- 09e6a02: A statement on an RLS client awaited inside `db.transaction(cb)` now runs in that transaction, even when it goes through `db` rather than `tx`, for example from a server action the callback calls. A page can load its parallel reads in one transaction by wrapping its prefetch in `db.transaction`. A `db.transaction` inside another one is now a savepoint of it, instead of a separate transaction.

## 0.8.0

### Minor Changes

- efda905: The `drizzle-orm` peer moves to `1.0.0-rc.5-5935859`, the same build as the
  `drizzle-kit` peer. Since rc.4, Drizzle drops `generatedAlwaysAsIdentity` values
  from inserts, and since rc.5 an `undefined` in a `db.query.*` `where` filter
  throws.

### Patch Changes

- 707eaf0: Lint fixes for Biome 2.5 and Ultracite 7.12, with no behavior change.
  `ActionSchema.parse` and the `RlsTestHarness` members are now declared as
  function-typed properties instead of methods.

## 0.7.1

### Patch Changes

- 84508e2: The RLS clients install the claims and the role in one statement. The role now
  goes through `set_config('role', …, true)`, the transaction-local equivalent of
  `set local role`, so every awaited statement makes one round trip fewer, and the
  clamped role is a bound parameter instead of raw SQL.

## 0.7.0

### Minor Changes

- d11a7cd: `defineDrizzleConfig` now moves each generated migration to where the Supabase CLI reads it.
  Set `moveGeneratedSql: false` to keep Drizzle Kit's layout.
  
  Apply migrations with the Supabase CLI.
  
  Switching from `drizzle-kit migrate`:
  
  1. Run `db:generate` once. It moves the existing migrations.
  2. Run `supabase migration repair --status applied <version...>` on each database that already has them. Otherwise `supabase db push` runs them all again.

## 0.6.0

### Minor Changes

- 626ef38: `defineAction` resolves to `null` when its handler resolves to `undefined`, and
  its return type says so (`ActionValue<T>`). A read action backed by a Drizzle
  `findFirst` that matched no row made TanStack Query throw "data is undefined".
  An action whose handler returns nothing now resolves to `null` instead of
  `undefined`.

## 0.5.0

### Minor Changes

- 22c763c: Add `defineFormAction` to `createRequestDb` in `@zeno-lib/db/next`: a server action that resolves to `ActionResult` (`{ ok: true, data }` or `{ ok: false, error: { fieldErrors, formErrors } }`) instead of throwing on invalid input, so field errors survive Next.js's production redaction of thrown messages. Field keys are TanStack Form names (`owners[0].percentage`). A `FieldValidationError` thrown by the handler is returned in the same shape; other errors still throw. `defineAction` is unchanged. Also exports `toActionError` and `toFieldName`.

## 0.4.0

### Minor Changes

- a6f8ba4: Add `@zeno-lib/db/next`: `createRequestDb({ supabase, relations })` returns a React-`cache`d `getRequestContext()` / `getRequestDb()` that verify the session with `getClaims()` and bind an RLS client to the full claims (throwing the exported `UnauthenticatedError` when there is no verified `sub`, never falling back to `anon`), plus `defineAction(schema, (db, input, context) => …)`, which turns a `"use server"` export into one line. `react >=19` is a new optional peer dependency, needed only by this entry.
- 2c248ae: Add the query and error helpers Drizzle has no equivalent for, and two options on existing helpers.
  
  - New `@zeno-lib/db/query` entry: `one` / `maybeOne` (PostgREST's `.single()` / `.maybeSingle()`), `excludedSet` + `definedValues` (the `onConflictDoUpdate` set that reproduces `.upsert()`: supplied, non-`undefined` columns only, never the conflict target, `id = excluded.id` when empty; `target` names another conflict target), and `functionPermissionTables` + `selectFunctionPermissions`, which ask the four `functionPolicies` functions for one table in a single statement.
  - New `@zeno-lib/db/errors` entry: `SqlState`, `toPostgresError` (unwraps Drizzle's `DrizzleQueryError` to the postgres.js error carrying the SQLSTATE) and `isConstraintViolation(error, constraints?, { code? })`.
  - `timestamps()` and `auditColumns()` take `mode: "date" | "string"`. The default is unchanged (`"date"`); `"string"` reads Postgres's text form and keeps microseconds.
  - The client factories take `requirePooler`, and `resolveDatabaseUrl` is exported from the root. With `requirePooler: true` a URL whose port is not `6543`, or whose host is local, throws at client creation. The default (`false`) keeps today's behaviour.

## 0.3.2

### Patch Changes

- 6d8feb3: Rebuild on `prepack`, so the published tarball actually contains its `dist`.
  
  **0.3.1 is broken and should not be used.** It carries the `exports` map pointing
  at `./dist/*.mjs` but no `dist` directory, so every import of it fails with
  `ERR_MODULE_NOT_FOUND`.
  
  `release` is a bare `changeset publish` on a runner that never runs `build`, and
  `dist` is gitignored, so nothing put it in the tarball. `prepack` is npm's hook
  for exactly this and runs before the tarball is created —
  `@zeno-lib/e2e` already does the same.
  
  Verified by deleting `dist` and running `npm pack`: the archive comes back with
  all ten `dist` files.

## 0.3.1

### Patch Changes

- 25ba0ec: `@zeno-lib/db` ships compiled output instead of raw TypeScript.
  
  `tsdown` now emits `dist/*.mjs` + `dist/*.d.mts` for the five entries and the
  `exports` map points at them. No import specifier changes — `@zeno-lib/db`,
  `/auth`, `/config`, `/schema` and `/triggers` are all still there, with the same
  types. `files` keeps `src` alongside `dist`.
  
  It was the only npm package here whose `exports` pointed at `./src/*.ts`, and
  that broke it in three ordinary places at once:
  
  - **Plain Node cannot import it.** Node's type stripping refuses files under
    `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`) and offers no
    flag to allow them, so a seed script, a cron entry or a one-off `node` command
    could not load the package at all.
  - **Turbopack rejects it** with `Unknown module type` — a `next build` fails the
    moment anything in the graph reaches it.
  - **A consumer that emits cannot typecheck against it.** Importing `.ts` needs
    `allowImportingTsExtensions`, which requires `noEmit`. A package that compiles
    to `dist` — anything using a compile-time transform, for instance — therefore
    could not use these types at all.
  
  Only the second has a consumer-side workaround (`transpilePackages`), and it
  papers over one symptom of the three.
  
  Every peer stays external, so `drizzle-orm`, `drizzle-kit`, `postgres` and
  `@supabase/supabase-js` remain bare specifiers in the output. That matters
  beyond bundle size: a second copy of `drizzle-orm` would give schema entities a
  different identity from the ones the consumer's own Drizzle Kit sees.

## 0.3.0

### Minor Changes

- fb89503: `functionPolicies` takes a per-operation argument, a qualified function name,
  and stops spelling out a redundant `WITH CHECK`.

  `argument` was a single `AnyPgColumn` passed to all four functions, so a schema
  whose functions do not share one signature could not use the helper at all. The
  common shape is that the row-scoped operations take the row and `insert` takes
  nothing, there being no row yet to authorise, only the caller:

  ```
  can_select_projects(id character varying)
  can_update_projects(id character varying)
  can_delete_projects(id character varying)
  can_insert_projects()
  ```

  `argument: t.id` emitted `can_insert_projects(projects.id)`, which does not exist;
  omitting it dropped the argument from the other three. It now takes a record as
  well, and an array for a function that takes several columns:

  ```ts
  functionPolicies(t, {
    argument: { delete: t.id, select: t.id, update: t.id },
  });
  functionPolicies(t, { argument: [t.profileId, t.organisationId] });
  ```

  An operation missing from the record, or set to `null`, is called with no
  arguments. A bare column still applies to all four, so existing calls are
  unchanged.

  `schema` qualifies the function name. It was emitted bare, so it had to be
  reachable through whatever `search_path` was in effect when the `CREATE POLICY`
  ran, which left out every helper living in its table's own schema:

  ```ts
  const billing = schema("billing");

  export const invoices = billing.table("invoices", { id: primaryId("uuid") }, (t) =>
    functionPolicies(t, { schema: "billing" })
  );
  ```

  ```sql
  CREATE POLICY "can_select_invoices" ON "billing"."invoices" AS PERMISSIVE FOR SELECT
    TO "authenticated" USING ((select "billing"."can_select_invoices"()));
  ```

  The default stays unqualified.

  The `update` policy is now `USING`-only. It carried the same expression in both
  `USING` and `WITH CHECK`, and Postgres reuses `USING` for the check when
  `WITH CHECK` is omitted, so the two spellings reject the same statement. The
  copy was visible in `pg_policy`, which matters when the schema being described
  already exists: `drizzle-kit pull` against a database whose update policies were
  written `USING`-only produces `USING`-only Drizzle, and switching those tables
  to `functionPolicies` then added a `polwithcheck` the database did not have.

  This changes the SQL generated for existing `functionPolicies` update policies,
  so the next `drizzle-kit generate` will propose dropping that `WITH CHECK`.

## 0.2.0

### Minor Changes

- 6ab02b3: Breaking: the audit column helpers in `@zeno-lib/db/schema` are functions now,
  so add `()` at every use site: `...timestamps()`, `...authorship()`,
  `...auditColumns()`, `createdBy: createdBy()`, `updatedBy: updatedBy()`.

  They used to be plain objects, which meant every table that spread one shared a
  single Drizzle column builder. Drizzle's builder methods mutate the builder and
  return it, so one table calling `.unique()` or `.references()` on a spread
  column changed that column on every other table too. Each call now returns
  fresh builders.

- f597928: `schema(name)` from `@zeno-lib/db/schema` applies snake_case casing and enables
  RLS, so a second schema behaves like the top-level `table` / `unsecureTable`
  pair instead of like drizzle's bare `pgSchema`.

  It used to be a straight re-export of `pgSchema`. The public `pgSchema(name)`
  overload takes no casing argument, so every column in a second schema was named
  after its TypeScript key while `table` in the same package cased them, and the
  result depended on which factory built the table. Its `.table` also left RLS
  off, which is the mistake `table` exists to prevent.

  ```ts
  const billing = schema("billing");

  billing.table("invoices", { ownerId: uuid() }); // "owner_id", RLS on
  billing.unsecureTable("rates", { ownerId: uuid() }); // "owner_id", RLS off
  ```

  Two things change for an existing call site. Column names in a second schema
  become snake_case, so a table that relied on the verbatim key now generates a
  rename; import `pgSchema` from `drizzle-orm/pg-core` directly to keep it. And
  `schema(...).table` now emits `ENABLE ROW LEVEL SECURITY`; use `.unsecureTable`
  for a table that intentionally has none.

  Everything else on the schema is untouched: `existing()`, `enum()`, `sequence()`,
  `view()` and `materializedView()` behave exactly as drizzle's do, and `isSchema`
  still recognises the result.

- 8cbdc7a: `auth.users` ships in full, from a new `@zeno-lib/db/auth` entrypoint.

  ```ts
  import { authUsers } from "@zeno-lib/db/auth";
  ```

  `drizzle-orm/supabase` exports 8 of the table's 35 columns, so putting `auth` in
  `schemaFilter` made drizzle-kit want to drop the other 27, and every consumer
  needing a foreign key into `auth.users` hand-wrote all 35 and got it wrong in a
  different way. This one is generated with `drizzle-kit pull` and pinned in a
  header comment to Supabase CLI 2.84.1, Postgres 17.6.1.095, GoTrue v2.188.1 and
  `auth.schema_migrations` 20260302000000. A test asserts the column count, so a
  Supabase bump that changes the shape fails loudly instead of drifting.

  **`authUsers` is no longer exported from `@zeno-lib/db/schema`.** Import it from
  `@zeno-lib/db/auth` instead. The other `drizzle-orm/supabase` re-exports
  (`anonRole`, `authenticatedRole`, `authUid`, `realtimeMessages` and the rest) are
  unchanged, and `authUserId()` still references the table for you, so most
  schemas need no import at all.

  The split is not tidiness. `drizzle-kit generate` applies no entity filter: it
  passes `() => true`, and its config schema accepts neither `schemaFilter` nor
  `entities`. Generating against `pgSchema("auth").existing()` with
  `schemaFilter: ["public"]` set still emits `CREATE TABLE "auth"."users"`. The
  only thing that keeps a Supabase-owned table out of your migration is it never
  reaching the files your `schema` glob reads, so it cannot live in the module you
  re-export from your schema barrel. Referencing it from a column stays safe: a
  table reached only through a `references()` thunk is never collected.

  The nine `auth` enums are not shipped. `auth.users` uses none of them (they
  belong to the `mfa_*`, `oauth_*` and `sso_*` tables), and drizzle-kit maps enums
  with no filter and no `existing` equivalent, so an exported one would be
  `CREATE TYPE` in every command.

  Several columns hold credential material (`encryptedPassword`, the `*Token`
  columns). Select the columns you need rather than `select()`.

- 8686804: Author columns are nullable and configurable, so deleting a Supabase user no
  longer fails, and they can reference something other than `auth.users`.

  `authUserId`, `createdBy`, `updatedBy`, `authorship` and `auditColumns` take
  three options, and a new `userId(reference, options?)` points an author column
  at a table of your own:

  | Option      | Default                                         | What it changes                                       |
  | ----------- | ----------------------------------------------- | ----------------------------------------------------- |
  | `reference` | `() => authUsers.id`                            | The foreign key target, or `null` for no foreign key. |
  | `actions`   | `{ onDelete: "set null", onUpdate: "cascade" }` | `onDelete` and `onUpdate` for that foreign key.       |
  | `notNull`   | `false`                                         | Whether the column is required.                       |

  Three things were wrong before. The target was fixed at `auth.users`, which RLS
  policies and PostgREST joins cannot read, so applications mirror it into a
  public `profiles` table and there was no way to say so. `notNull` plus that
  reference meant deleting a user failed, because the audit trail held the row,
  which is the opposite of what an audit trail wants. And there was no way to pass
  `onDelete` or `onUpdate` at all.

  Two changes need action at existing call sites:

  - **`authUserId(name)` takes options now**, so `authUserId("owner_id")` becomes
    `authUserId({ name: "owner_id" })`. Every other configurable helper in this
    package already takes an options object.
  - **Author columns are nullable**, so the next `drizzle-kit generate` emits an
    `ALTER TABLE` dropping `NOT NULL` and adding
    `ON DELETE SET NULL ON UPDATE CASCADE`. Pass `{ notNull: true }` to keep the
    old shape.

  An **ownership** column that an RLS policy keys on should take
  `{ notNull: true }`. `authUserOwns` builds `owner_column = auth.uid()`, which is
  `NULL` rather than `true` for a null owner, so the row would be invisible and
  could not be inserted. Nullable is right for an audit trail and wrong for
  ownership.

  When `notNull` is `true` the default actions become
  `{ onDelete: "restrict", onUpdate: "cascade" }`: `SET NULL` against a `NOT NULL`
  column is a foreign key that can never fire, so it would turn a failed user
  delete into a more confusing one.

  `createdBy` and `updatedBy` keep their `auth.uid()` default. `auth.uid()` is
  already `NULL` without a session, so an admin or `service_role` write records
  `NULL` either way; what changes is that it no longer fails loudly. Reach for
  `{ notNull: true }` when a row must always have an author.

- c5e2edc: Policy helpers for the schemas the owner helpers do not fit.

  The five `authenticatedOwner*Policy` helpers assume `owner_column = auth.uid()`.
  That holds for a single-table demo and stops holding as soon as access depends
  on anything but the row's own owner column, at which point every policy was
  written out by hand and every one repeated `to: authenticatedRole`.

  `authenticatedSelectPolicy(name, config?)`, and the same for insert, update,
  delete and all, preset the role and leave the condition to you:

  ```ts
  authenticatedSelectPolicy("posts_read", {
    using: sql`is_published(posts.id)`,
  });
  ```

  `functionPolicies(columns, options?)` writes all four operations at once, each
  delegating to a `security definer` function, which is the usual answer for
  access that a single column cannot express and the standard advice for keeping
  RLS predicates out of the planner's way:

  ```ts
  export const posts = table("posts", { id: primaryId("uuid") }, (t) =>
    functionPolicies(t, { argument: t.id })
  );
  ```

  ```sql
  CREATE POLICY "can_select_posts" ON "posts" AS PERMISSIVE FOR SELECT
    TO "authenticated" USING ((select "can_select_posts"("posts"."id")));
  -- insert gets WITH CHECK, update gets both, delete gets USING
  ```

  It puts the condition in the clause each operation takes, and wraps the call in
  a `select` so Postgres evaluates it once per statement rather than once per row.
  `argument` is optional, since some such functions take none; `prefix` (default
  `"can"`) and `name` control the generated names. It takes the columns object the
  extra callback gives you rather than the table, because naming a table inside
  its own definition makes its type circular; the table name comes from the
  columns, so it stays right through a rename. You write the functions; this
  writes the policies that call them.

  Nothing is removed. The existing generic and owner helpers are unchanged.

- a024581: `defineDrizzleConfig` stops `drizzle-kit push` dropping Supabase's roles, and
  stops it diffing the `auth` schema.

  `entities.roles.provider: "supabase"` excludes eight role names. A stock
  Supabase project has 26, so drizzle-kit managed the other 18 (`pg_monitor`,
  `pgbouncer`, `postgres`, `supabase_replication_admin` and the rest): it found
  them in the database, could not see them declared, and offered a `DROP ROLE` for
  each. The workaround was a generated `roles.ts` nobody reads, or a
  hand-maintained exclude list that rots as Supabase adds roles. The preset now
  adds them to `entities.roles.exclude`, keeping any excludes of your own, and
  exports the list as `supabaseManagedRoles`.

  `schemaFilter` now defaults to `["public"]`. Without it, `push` and `pull` diff
  `auth`, `storage` and `realtime`, which Supabase owns and changes on upgrades.
  If you have your own non-`public` schema, list it rather than dropping the
  filter:

  ```ts
  export default defineDrizzleConfig({ schemaFilter: ["public", "billing"] });
  ```

  Both settings bind `drizzle-kit push` and `drizzle-kit pull` only.
  `drizzle-kit generate` diffs your schema files against the previous snapshot
  rather than a database, and its config accepts neither `entities` nor
  `schemaFilter`, so it never emitted `DROP ROLE` to begin with and still does not
  filter by schema.

- 7fcc99f: Match the primary key helpers to the tables Supabase creates

  `primaryId(kind)` takes `"sequential"`, `"uuid"` or `"assigned"`, and each kind
  emits the column Supabase itself creates for that choice. It defaults to
  `"sequential"`, the id the table editor gives a new table. When the kind alone
  isn't enough, call `sequentialPrimaryId()`, `uuidPrimaryId()` or
  `assignedPrimaryId()` and pass options.

  Two existing calls now emit different SQL, and both still compile, so nothing
  will warn you:

  | Call                      | Was                                          | Now                                       |
  | ------------------------- | -------------------------------------------- | ----------------------------------------- |
  | `primaryId()`             | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | `bigint GENERATED BY DEFAULT AS IDENTITY` |
  | `primaryId("sequential")` | `integer GENERATED ALWAYS AS IDENTITY`       | `bigint GENERATED BY DEFAULT AS IDENTITY` |

  The old `"sequential"` matched no table the Supabase dashboard creates.
  `integer` caps at 2.1 billion rows, and `generated always` rejects the
  client-supplied ids that seeds and upserts need. The bare call used to give you
  a UUID key, where the dashboard's own default is an identity column.

  If you have a column from either, the next `drizzle-kit generate` will emit an
  `ALTER TABLE` that changes its type, so check your call sites first. To keep
  what you have, write `uuidPrimaryId()` for the bare call and
  `sequentialPrimaryId({ type: "integer", generated: "always" })` for the other.

  `uuidPrimaryId({ defaultRandom: false })` is also new. It skips the
  `gen_random_uuid()` default, for a table mirroring `auth.users` whose id comes
  from the referenced row. The column becomes required on insert.

- ac9d791: The update-side audit columns are owned by Postgres triggers now, and the
  Drizzle-side hooks are gone.

  `timestamps()` set `updatedAt.$onUpdate(...)` and `updatedBy()` set
  `$onUpdate(() => authUid)`. Both are applied while Drizzle builds its own
  statement, so a write arriving through PostgREST (the `supabase-js` client, the
  dashboard, any REST caller) never ran them, and in a Supabase app that is most
  writes. The columns were right only when you happened to write through Drizzle,
  which is worse than a column you know needs a trigger. Both hooks are removed,
  and `timestamps()` loses its `onUpdate` option with them.

  A new `@zeno-lib/db/triggers` entrypoint returns the SQL that puts the columns
  in Postgres's hands, where every writer reaches them:

  ```ts
  import { auditTriggers } from "@zeno-lib/db/triggers";

  console.log(auditTriggers(posts));
  ```

  Drizzle Kit emits no trigger DDL, so the route is
  `drizzle-kit generate --custom`, which writes an empty migration that is still
  tracked: its snapshot links into the chain, so `drizzle-kit migrate` applies and
  records it. **This is now a required step for any table using `timestamps()`,
  `authorship()` or `auditColumns()`.** Without it, `updated_at` and `updated_by`
  keep their insert values forever.

  `auditTriggers` covers both columns; `updatedAtTrigger` and `updatedByTrigger`
  cover one each. All three read the table's real name and schema, accept a plain
  table name, take `column` / `name` / `schema` overrides, and emit re-runnable
  SQL.

  **Bug fix in the same area:** `createdBy()` and `updatedBy()` defaulted to
  `authUid`, which is `(select auth.uid())`. Postgres rejects a subquery in a
  column `DEFAULT` with "cannot use subquery in DEFAULT expression", so any
  migration containing those columns failed to apply. They default to a bare
  `` sql`auth.uid()` `` now, which is legal and resolves the same claim.

  `timestamps()` also takes `withTimezone` (default `true`) and `precision` (0 to
  6), forwarded by `auditColumns()`.

## 0.1.0

### Minor Changes

- 0cc1ea8: Add `@zeno-lib/db`: Drizzle ORM wrapper for Supabase Postgres. Owns schema, migrations, RLS roles & policies, and typed queries; coexists with `@zeno-lib/supabase` which keeps owning Auth, Storage, and SSR client wiring.

  Public surface:

  - `@zeno-lib/db` — five client factories. Each takes an optional Drizzle config (`{ relations?, logger?, casing? }`) plus an optional `connectionString` that defaults to `SUPABASE_DATABASE_URL` (throwing `"Missing SUPABASE_DATABASE_URL environment variable"` if neither resolves). All clients are queried directly — `await db.select().from(t)`, `await db.query.t.findMany()`, `db.transaction(cb)`, `db.close()`:
    - `createAdminClient(config?)` bypasses RLS (webhooks, admin tasks, background jobs, seeding), running as the connection `postgres` role; no Supabase client needed.
    - `createAuthClient(supabase, config?)` is RLS-scoped to a Supabase client: verified claims are resolved via `supabase.auth.getClaims()` on every query, so it always reflects the live session.
    - `createSupabaseClient(accessToken, config?)` is RLS-scoped to an already-verified, decoded token (`SupabaseToken` — the `role` + `sub` claims).
    - `createAnonClient(config?)` runs every query as `anon`.
    - `createServiceClient(config?)` runs every query as `service_role` (BYPASSRLS) — the only path to `service_role`. User tokens (`createAuthClient` / `createSupabaseClient`) clamp the role to `anon | authenticated`, so a forged `service_role` claim is downgraded to `anon`.
    - Each awaited single statement is recorded and replayed inside its own RLS transaction (claims set via transaction-local `set_config(..., true)`, role via `set local role`); `db.transaction(cb)` runs several statements under one atomic RLS transaction. `relations` (from `defineRelations`) enables the relational query API. Pools are cached per `(kind, connectionString)` and reference-counted by `close()`.
  - `@zeno-lib/db/config` — `defineDrizzleConfig({ schema, ...overrides })` preset for `drizzle.config.ts`. Defaults `out: "./supabase/migrations"`, dialect `postgresql`, reads `SUPABASE_DATABASE_URL`, and sets `entities.roles.provider: "supabase"` so Supabase built-in roles aren't touched.
  - `@zeno-lib/db/schema` — re-exports of `anonRole`, `authenticatedRole`, `serviceRole`, `postgresRole`, `supabaseAuthAdminRole`, `authUsers`, `authUid`, `realtimeMessages`, `realtimeTopic` from `drizzle-orm/supabase`, plus a `timestamps` mixin.

  Peer deps: `drizzle-orm 1.0.0-rc.3`, `drizzle-kit 1.0.0-rc.3`, `postgres >=3.4`.
  Consumers import Drizzle, Drizzle Kit, and `postgres-js` APIs directly from
  those packages.

- 2215066: Add `@zeno-lib/schema`, a pure Drizzle table to Zod helper package. It peers on
  `drizzle-orm@1.0.0-rc.3` and `zod>=4`, exports
  `defineTableSchema(table, options?)`, returning `select`, `insert`, and
  `update` Zod schemas, and re-exports Drizzle ORM's first-party Zod helpers.

  Upgrade `@zeno-lib/db` to expect `drizzle-orm@1.0.0-rc.3` and
  `drizzle-kit@1.0.0-rc.3` as peer dependencies, matching Drizzle's v1 schema and
  Zod documentation.
