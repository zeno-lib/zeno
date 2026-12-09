# `@zeno-lib/url-state`

URL state on [nuqs](https://nuqs.dev) that local storage remembers. The user guide is in
[`building-ui/url-state`](../../apps/docs/content/docs/core-framework/building-ui/url-state.mdx).

## Rules

- **Never read storage in the server snapshot.** `useSyncExternalStore`'s server snapshot is
  `null`, so the server and hydration render the URL's states and only the next render restores.
  Reading storage there mismatches on every full load with something stored.
- **Keep the restore in its own task** (the `setTimeout` in the effect). nuqs drops the URL updates
  queued before the navigation that mounted the page writes its history entry, so a direct
  `setQueryStates` from the effect is lost after client navigation.
- **Write storage only from the setter**, never from the URL. A link someone opens must not
  overwrite the choice they kept.
- **Keep `nuqs`, `next` and `react` in tsdown's `deps.neverBundle`.** A bundled nuqs reads a
  different adapter context from the app's and throws that no adapter is mounted.
