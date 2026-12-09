# @zeno-lib/fallow

The [fallow](https://fallow.tools) preset for a Next.js, Supabase and Drizzle monorepo. Extend it in
`.fallowrc.jsonc` with `"extends": "npm:@zeno-lib/fallow"`.

fallow's `extends` replaces the preset's array with yours instead of merging them, and the preset's
credits are plugins in `framework`. So never set `framework`: write your own plugins in
`fallow-plugin-<name>.jsonc` files at the root, which fallow loads next to the preset's.

See [Dead code & duplication](https://www.zeno-lib.com/docs/foundation/getting-started/dead-code).
