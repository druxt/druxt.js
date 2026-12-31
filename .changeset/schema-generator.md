---
'@druxt/schema': minor
---

feat(#982): `@druxt/schema/generator` exports `DruxtSchema`, the generator the build uses.

It has no framework import, so a plain Node script builds a schema with it. Its `getSchema()` and `getSchemaById()` resolve `undefined` where 1.x resolved `false`.
