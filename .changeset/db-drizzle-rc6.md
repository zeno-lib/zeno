---
"@zeno-lib/db": minor
---

The `drizzle-orm` and `drizzle-kit` peers move to `1.0.0-rc.6`. Drizzle no longer installs
its own decoders on the postgres-js client, so `db.execute(sql)` now returns what postgres-js
parses by default: a `timestamptz`, `timestamp` or `date` column comes back as a `Date`, not a
string, and loses its microseconds. Cast it to `text` in the SQL to keep the old value. Typed
selects and relational queries are unchanged. `drizzle-orm` is now ESM only, and drops its
query cache (`db.$cache`, `.$withCache()`) and `.concurrently()` on indexes.
