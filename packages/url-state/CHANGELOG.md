# @zeno-lib/url-state

## 0.1.0

### Minor Changes

- 915631d: New package: nuqs query states that local storage remembers. `@zeno-lib/url-state/parsers` is server-safe and holds everything but the hook; `@zeno-lib/url-state/stored-query-states` is the client hook.
  
  - `defineQueryStates(key, fields)` names a page's states at module scope. A field is a nuqs parser, or `[urlKey, parser]` when the URL spells it differently.
  - `useStoredQueryStates(storageKey, queryStates)` is nuqs' `useQueryStates` that keeps every change made through its setter under `storageKey`. The URL wins; a URL that names none of the states gets the stored ones back, after hydration on a full load. Defaults are never kept, and `undefined` as the key keeps nothing.
  - `parseAsListOf(itemParser)` is `parseAsArrayOf`, except that a list none of whose values parses falls back to its default instead of reading as an empty list. `parseAsLiteralList(values, defaultValue)` is one of string literals.
  - `createQueryStatesStorage(parsers, urlKeys)` is the conversion to and from what is stored, without React.
