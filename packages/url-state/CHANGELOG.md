# @zeno-lib/url-state

## 0.2.0

### Minor Changes

- 98104e0: Fixes to `useStoredQueryStates`, and a separator for `parseAsListOf`.
  
  - The hook tells whether a state is in the URL through nuqs, not `next/navigation`'s `useSearchParams`. It no longer throws outside the Next.js App Router (`NuqsTestingAdapter`, other nuqs adapters), and `next` is no longer a peer dependency.
  - A change made through the setter from a URL that names none of the states no longer restores itself while the URL catches up, so a call site's debounce (`limitUrlUpdates: debounce(…)`) is kept. Once the update lands, a bare URL restores again, even on a page that stayed mounted.
  - On a URL that names none of the states, the setter builds on the kept choice instead of the defaults. A change made before the restore lands, or from a mount effect during hydration, no longer erases what was kept.
  - `parseAsListOf(itemParser, separator)` passes `separator` (`","` by default) to `parseAsArrayOf`.
  - The docs now say that a state the server reads needs `.withOptions({ shallow: false })`, or neither a change nor the restore makes the server fetch again.

## 0.1.0

### Minor Changes

- 915631d: New package: nuqs query states that local storage remembers. `@zeno-lib/url-state/parsers` is server-safe and holds everything but the hook; `@zeno-lib/url-state/stored-query-states` is the client hook.
  
  - `defineQueryStates(key, fields)` names a page's states at module scope. A field is a nuqs parser, or `[urlKey, parser]` when the URL spells it differently.
  - `useStoredQueryStates(storageKey, queryStates)` is nuqs' `useQueryStates` that keeps every change made through its setter under `storageKey`. The URL wins; a URL that names none of the states gets the stored ones back, after hydration on a full load. Defaults are never kept, and `undefined` as the key keeps nothing.
  - `parseAsListOf(itemParser)` is `parseAsArrayOf`, except that a list none of whose values parses falls back to its default instead of reading as an empty list. `parseAsLiteralList(values, defaultValue)` is one of string literals.
  - `createQueryStatesStorage(parsers, urlKeys)` is the conversion to and from what is stored, without React.
