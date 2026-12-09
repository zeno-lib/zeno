---
"@zeno-lib/url-state": minor
---

Fixes to `useStoredQueryStates`, and a separator for `parseAsListOf`.

- The hook tells whether a state is in the URL through nuqs, not `next/navigation`'s `useSearchParams`. It no longer throws outside the Next.js App Router (`NuqsTestingAdapter`, other nuqs adapters), and `next` is no longer a peer dependency.
- A change made through the setter from a URL that names none of the states no longer restores itself while the URL catches up, so a call site's debounce (`limitUrlUpdates: debounce(…)`) is kept. Once the update lands, a bare URL restores again, even on a page that stayed mounted.
- On a URL that names none of the states, the setter builds on the kept choice instead of the defaults. A change made before the restore lands, or from a mount effect during hydration, no longer erases what was kept.
- `parseAsListOf(itemParser, separator)` passes `separator` (`","` by default) to `parseAsArrayOf`.
- The docs now say that a state the server reads needs `.withOptions({ shallow: false })`, or neither a change nor the restore makes the server fetch again.
