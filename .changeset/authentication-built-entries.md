---
"@zeno-lib/authentication": patch
---

The npm entries (`confirm/index` and `callback/index`) now ship built JavaScript with type
declarations from `dist/`, instead of raw TypeScript from `src/` that an installed copy could not
compile ("Unknown module type" in `next build`).
