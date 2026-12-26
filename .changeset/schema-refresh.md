---
'@druxt/schema': minor
---

feat(#982): the Nuxt server regenerates a schema after a Druxt cache clear, without a new build.

The schemas generated at build are the default. The server regenerates through the build Consumer, and stores the result until the next clear. When a regeneration fails, the schema held before it stays. `druxt.schema.refresh: false` turns it off, and a static site uses the schemas generated at build.
