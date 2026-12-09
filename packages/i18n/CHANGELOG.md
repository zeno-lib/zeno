# @zeno-lib/i18n

## 0.1.0

### Minor Changes

- 3121a7e: New package: a check that every next-intl locale has every message, for CI.
  
  - `zeno-i18n check [--reference <locale>] <dir>...` finds every message tree under each directory (any directory holding files named for a locale tag, such as `en.json` or `pt-BR.json`, so a flat app bundle and nested per-document trees alike; other JSON files such as `package.json` are ignored, and symlinks are followed), compares each locale with the reference locale (`en` by default), and exits 1 on a missing or extra key, a locale file a tree lacks, or a file that isn't a JSON object. Each issue prints with its file and full dotted key. A directory that doesn't exist or holds no message file fails, so a mistyped path can't pass.
  - `checkMessages({ roots, referenceLocale })` from `@zeno-lib/i18n/check` returns the same result as data, to run the check from a script or a Vitest test.
