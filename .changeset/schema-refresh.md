---
'@druxt/schema': minor
---

feat(#982): the Nuxt server regenerates a schema after a Druxt cache clear, without a new build.

The schemas generated at build are the default. The server regenerates through the build Consumer, and stores the result until the next clear. When a regeneration fails, the schema held before it stays. `druxt.schema.refresh: false` turns it off, and a static site uses the schemas generated at build.

1.x regenerated a schema on first use, and on every request under `nuxt dev`. Druxt 2 waits for the first clear in both. A restarted server on memory storage serves the build's schemas until the next clear.
