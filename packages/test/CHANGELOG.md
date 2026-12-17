# @zeno-lib/test

## 0.2.4

### Patch Changes

- 0dea81b: Update `@testing-library/user-event` to 14.6.15 and `jsdom` to 31.3.0.

## 0.2.3

### Patch Changes

- 0d4187d: Update `@tanstack/react-form` to 1.33.6 (`@zeno-lib/forms`), and `@testing-library/user-event` to 14.6.14 and `@vitejs/plugin-react` to 6.3.1 (`@zeno-lib/test`).

## 0.2.2

### Patch Changes

- 0948d79: Update `devalue` to 6.0.4 (`@zeno-lib/query`) and `@testing-library/user-event` to 14.6.13 (`@zeno-lib/test`).

## 0.2.1

### Patch Changes

- dba56ec: Update `jsdom` to 31.0.1 and `@testing-library/user-event` to 14.6.12.

## 0.2.0

### Minor Changes

- fe63757: Update `jsdom` to 31.0.0, `@vitejs/plugin-react` to 6.3.0 and `@testing-library/user-event` to 14.6.9. jsdom 31 computes CSS through a new engine and moves focus off elements that stop being focusable, so tests that assert computed styles or focus can see different values.

## 0.1.3

### Patch Changes

- ac2435d: Update `@vitejs/plugin-react` to 6.2.1.

## 0.1.2

### Patch Changes

- 6ec1ead: Update `@testing-library/user-event` to 14.6.8 and `jsdom` to 30.1.3.

## 0.1.1

### Patch Changes

- 707eaf0: Lint fixes for Biome 2.5 and Ultracite 7.12, with no behavior change.
  `ActionSchema.parse` and the `RlsTestHarness` members are now declared as
  function-typed properties instead of methods.
- e9ff3ff: Update `@testing-library/react` to 16.3.3, `@testing-library/user-event` to
  14.6.7 and `@vitejs/plugin-react` to 6.1.2.
- 875a047: Update `jsdom` to 30.1.2. jsdom 30 supports Node `^22.22.2 || ^24.15.0 || >=26`,
  so the React preset now needs at least Node 24.15 on the 24 line.
- 29fc2e3: The `vitest` peer range accepts Vitest 5 (`^4.1.0 || ^5.0.0`), the version the
  presets are built and tested against.

## 0.1.0

### Minor Changes

- 4c5d7a7: Add `@zeno-lib/test/supabase`, an RLS test harness for Supabase. `createRlsTestHarness({ admin, client, createDb?, onCreateUser? })` creates real Auth users through the admin API, signs them in on one publishable-key client, and exposes a database handle bound to that client (pass `createAuthClient` from `@zeno-lib/db`), so one handle is `anon` while signed out and the user after sign-in. Domain setup such as role rows goes in `onCreateUser`. `cleanUp()` retries transient Auth errors (`AuthRetryableFetchError`, 429, 502–504) a bounded number of times, treats an already-deleted user as deleted, and still signs out and closes the handle when a delete fails. Also exports `signInAs`, `idsSeen` and `deleteAuthUser`. `@supabase/supabase-js` is a new optional peer dependency.

## 0.0.3

### Patch Changes

- 448249c: Stop re-exporting vitest

## 0.0.2

### Patch Changes

- 478dd8f: Put vitest and vite in peerDependencies. Use tsdown to bundle package.

## 0.0.1

### Patch Changes

- 439319c: First npm release
