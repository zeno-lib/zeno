---
"@zeno-lib/authentication": patch
---

The npm entries (`confirm/index` and `callback/index`) now ship built JavaScript with type
declarations from `dist/`, instead of raw TypeScript from `src/` that an installed copy could not
compile ("Unknown module type" in `next build`). Only those two entries are exported: the other
`confirm/*` and `callback/*` modules were internal and are no longer reachable. The handlers and the registry auth flows also
type-check in an app with Next's `typedRoutes` on.
