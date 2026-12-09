# `@zeno-lib/url-state`

URL state on [nuqs](https://nuqs.dev) that local storage remembers. The user guide is in
[`building-ui/url-state`](../../apps/docs/content/docs/core-framework/building-ui/url-state.mdx).

## Rules

- **`parsers.ts` stays server-safe.** No `"use client"`, no React or `next/navigation`, and its
  runtime imports come from `nuqs/server`: nuqs' root entry is itself a `"use client"` module, so
  importing a value from it turns every export of `parsers` into a client reference on the server.
  Type-only imports from `nuqs` are fine. Anything that needs the browser goes in
  `stored-query-states.ts`.
- **Never read storage in the server snapshot.** `useSyncExternalStore`'s server snapshot is
  `null`, so the server and hydration render the URL's states and only the next render restores.
  Reading storage there mismatches on every full load with something stored.
- **Keep the restore in its own task** (the `setTimeout` in the effect). nuqs drops the URL updates
  queued before the navigation that mounted the page writes its history entry, so a direct
  `setQueryStates` from the effect is lost after client navigation.
- **Tell whether a state is in the URL through nuqs** (the `parseAsString` hook), never
  `next/navigation`'s `useSearchParams`. The URL lags the setter's change by nuqs' throttle or a
  call site's debounce, so the hook would read its own storage write as a choice to restore, and
  the restore would flush that debounce. For the same reason, the hook doesn't restore while a
  setter's update is still on its way to the URL (nuqs shows the URL's states again as it flushes).
  Never make that permanent: a mounted page reached again through a bare link must restore.
- **Write storage only from the setter**, never from the URL. A link someone opens must not
  overwrite the choice they kept.
- **Keep `nuqs` and `react` in tsdown's `deps.neverBundle`.** A bundled nuqs reads a
  different adapter context from the app's and throws that no adapter is mounted.
