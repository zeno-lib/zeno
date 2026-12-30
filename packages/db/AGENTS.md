# `@zeno-lib/db`

Drizzle helpers for Supabase Postgres. The user guide is in
[`data-management/database`](../../apps/docs/content/docs/core-framework/data-management/database/index.mdx).
This node holds what the code and the guide don't make obvious.

## Package rules

- **Import the package's own files relatively** (`../src/schema`, `./src/config`), never through
  `@zeno-lib/db/*`. `types:check` runs before `build`, so a self-reference resolves against a
  `dist/` that doesn't exist yet.
- **Keep every peer in tsdown's `deps.neverBundle`.** A bundled second copy of `drizzle-orm` gives
  schema entities a different identity from the ones the consumer's Drizzle Kit sees.
- **Never point `exports` back at `src/`.** Plain Node, Turbopack and any consumer that emits all
  reject TypeScript under `node_modules`, and nothing fixes that from outside.
- **Export only Zeno-owned helpers and curated `pg-core` aliases.** Consumers import `drizzle-orm`
  and `postgres` and run `drizzle-kit` from their own peer installs.
- **`FormMutationResult` is duplicated in `@zeno-lib/forms/lib/form-mutation-result`**, because
  neither package depends on the other. Change both together and keep it plain JSON (no class
  instances, no `Map`).
- **The function naming convention is shared** between `functionPolicies` and
  `selectFunctionPermissions` through `src/function-names.ts`.
- **`pnpm test` needs the local Supabase stack** (`pnpm dev`), because
  `test/rls.integration.test.ts` runs in the same pass. `pnpm exec vitest clients` is a
  connection-free unit run.

## Security invariants

- **The RLS clients clamp a user token's `role` to `anon | authenticated`** through
  `ALLOWED_RLS_ROLES` before `set_config('role', …, true)`, defaulting to `anon`. Keep that
  allowlist: it is what stops a forged claim from escalating to `service_role`, which only
  `createServiceClient` grants (through `fixedContext`), never a JWT.
- **`createServiceClient` clamps nothing.** Never feed it a user-supplied token.
- **`createSupabaseClient` trusts the decoded token it is given** and doesn't re-verify it.
  `createAuthClient` verifies through `auth.getClaims()` before every transaction.
- **Every export of a `"use server"` file is a public endpoint.** Never put `"use server"` in the
  module that calls `createRequestDb`, never export `getRequestDb` / `getRequestContext` from one,
  and never accept a `db` or a user id in a mutation's input (take the author from
  `context.claims.sub`).
- **`getRequestContext` never falls back to `anon`.** Without a verified `sub` it throws
  `UnauthenticatedError`.
- **`getRequestContext` refuses a token that carries `client_id`.** An OAuth client's token has
  the user's full rights, and with its refresh token it makes a cookie session. Only
  `getBearerContext` takes it, where `bearer.client` decides which clients get in.
- **Errors never echo the database URL**, which carries the password.
- **Claims are set with `set_config(..., true)`** inside each transaction, so they reset at commit
  or rollback and never leak across requests. `app.via` and `app.source` must stay in that same prologue
  statement: set alone, each is its own transaction and is gone before the write it labels.
- **A statement joins only an open `db.transaction` of its own handle.** The `AsyncLocalStorage` is
  per handle, so a handle that runs as someone else never joins. The scope closes only after the
  statements it started have settled: postgres-js returns the connection to the pool at commit, and
  a statement sent after that runs as the login role, outside RLS.

## Drizzle Kit traps

- **Never re-export `authUsers` from the barrel a `drizzle.config.ts` reads.** `drizzle-kit
  generate` applies no entity filter, so it would emit `CREATE TABLE "auth"."users"`; that's why it
  lives at `@zeno-lib/db/auth`. A table reached only through a `references()` thunk is never
  collected, so foreign keys to it are safe. `src/auth-schema.test.ts` asserts the barrel emits no
  `auth` entities; `realtimeMessages` still leaks (#152).
- **Don't ship the `auth` enums.** `fromDrizzleSchema` maps enums with no filter, so each one would
  be a `CREATE TYPE`.
- **Role and schema filters bind `push` and `pull`, never `generate`** (verified against
  `drizzle-kit@1.0.0-rc.3`). A Supabase-owned table stays out of a generated migration only by not
  being exported from the files the `schema` glob reads. Don't override `entities` or
  `schemaFilter` without re-merging what the preset sets.
- **`drizzle-kit migrate` and drizzle-orm's `migrate()` apply nothing and still report success.**
  `defineDrizzleConfig` moves each `<name>/migration.sql` to `<name>.sql` for the Supabase CLI.
  `moveGeneratedSql: false` keeps the folder layout.
- **The move runs on the drizzle-kit process's `exit`**, so it relies on drizzle-kit loading the
  config in the process that writes the migration.
- **Never move or rename a snapshot.** Without `<out>/<name>/snapshot.json`, the next `generate`
  recreates every table.
- **Never declare Supabase's built-in roles**, and never hand-write policies in
  `supabase/migrations/`. Reference the roles through the `.existing()` exports; policies come from
  the schema helpers.

## Schema traps

- **Use `table(...)` and `unsecureTable(...)`, never `.enableRLS()`**, and `schema(...)` for a second
  schema, never `pgSchema(...)`, whose public overload takes no casing and leaves RLS off.
- **`serverManaged()`, `databaseManaged()`, `withRule()` and `described()` only work inside the
  columns of Zeno's `table` functions.**
  Those read the markers off the builders; drizzle's own `pgTable` drops them, silently.
- **A helper that emits a column only the server or the database writes marks it itself**
  (`timestamps()`, `createdBy()`, `authUserId({ defaultToCurrentUser })`). A marker can't be
  added by a call chained after the helper, and `@zeno-lib/schema` matches no names.
- **The column rules key (`"~zeno"`) is mirrored in `@zeno-lib/schema`** (`COLUMN_RULES_KEY`).
  `src/column-rules.test.ts` fails if the two drift.
- **`syncRows` reads an `ownedRows` descriptor by shape** (`OwnedTableRows` in `src/query.ts`),
  since neither package imports the other. Change its `table` and `parent` with `@zeno-lib/schema`;
  `test/sync-rows.integration.test.ts` passes one from there.
- **Primary key defaults track the Supabase table editor, not Drizzle**
  (`bigint … generated by default as identity`). `generated always` rejects client-supplied ids,
  which breaks seeds and upserts.
- **An ownership column an RLS policy keys on needs `notNull: true`.** `owner_column = auth.uid()` is
  `NULL` for a null owner, so the row is invisible and can't be inserted.
- **`timestamps()`, `authorship()` and `auditColumns()` need the triggers from
  `@zeno-lib/db/triggers`.** `updated_at` and `updated_by` have no column default, and Drizzle's
  `$onUpdateFn` never runs for a PostgREST write. `test/rls.integration.test.ts` covers both.
- **`authUid` is not a legal column `DEFAULT`**, because it is a subquery. The author helpers use a
  bare `` sql`auth.uid()` ``.
- **`timestamps({ mode: "string" })` renders `timestamp(3)` where the date mode renders
  `timestamp (3)`.** Same type, but a text diff shows the change.
- **`excludedSet` with the default `"id"` target fails on a junction keyed by its foreign keys**
  (`No values to set`). Pass `target`, or use `onConflictDoNothing`.

## Runtime traps

- **Pass a stable `relations` object.** Pools are cached per `(kind, connectionString)`, and a client
  built without `relations` loses `db.query.*`.
- **Never `close()` a `/next` handle.** It shares the reference-counted `rls` pool, so closing it per
  request forces a cold reconnect for everyone.
- **`getRequestContext` memoises only inside a server render**, not across server actions.
- **`defineMutation` parses before it authenticates**, so a signed-out caller with a bad payload
  gets the schema error, not `UnauthenticatedError`.
- **Next redacts a thrown server-action error in production.** That's why `defineFormMutation`
  returns its failures, and why `FieldValidationError` is only special inside it.
- **Any `postgres-js` client on the transaction pooler (port 6543) needs `prepare: false`.**
- **`@zeno-lib/query` reads the type-only `"~fields"` key of a query with `defaultFields` by its shape**
  (`FieldsMarkerOf` in its `src/query-caller.ts`), since its source doesn't import this package.
  Change the keys of `FieldsMarker` (`outputByFields` and `paths`) and of `OutputByFields` (`fields`
  and `output`) on both sides together; `query-caller.test-d.ts` fails if they drift.
- **`PageRowId` imports `RelationalQueryBuilder` from `drizzle-orm/pg-core/query-builders/query`**, a
  deep, type-only path. After a Drizzle upgrade, `test/find-page.integration.test.ts` stops
  type-checking if `rows` receives `unknown[]` ids.

## Regenerating auth.users

`src/auth-schema.ts` is generated, not hand-written. After a Supabase CLI bump:

```bash
pnpm --filter @zeno-lib/db dev            # start the local stack
pnpm exec supabase --version              # record the pins in the file header
docker ps --format '{{.Names}}\t{{.Image}}' | grep supabase_
docker exec supabase_db_db psql -U postgres -t -A \
  -c "select version from auth.schema_migrations order by version desc limit 1;"

pnpm --filter @zeno-lib/db exec drizzle-kit pull \
  --dialect=postgresql \
  --url=postgresql://postgres:postgres@127.0.0.1:54322/postgres \
  --out=/tmp/auth-pull --schemaFilter=auth --introspect-casing=camel
```

Take only the `users` table body from `/tmp/auth-pull/schema.ts` and drop the rest (`relations.ts`,
the other `auth` tables, every enum, the generated migration and snapshot). `pull` emits
`usersInAuth` and a bare `pgSchema("auth")`; rename to `authUsers` and add `.existing()`, which
`pull` never writes. Update the pins in the header comment, then let the column-count assertion in
`src/auth-schema.test.ts` tell you whether the shape moved.
