---
'@druxt/schema': minor
---

feat(#982): `@druxt/schema/server` answers `undefined` where there is no schema, and `MISSING` where Drupal has no such display.

`SchemaGenerator.getSchemaById()` resolves `SchemaData | undefined`. `SchemaHold.get()` resolves `SchemaData | MISSING | undefined`: `MISSING` means Drupal has no such display, and `undefined` means nothing is held. Import `MISSING` from `@druxt/schema/runtime` or `@druxt/schema/server`. The `refreshed` callback given to `createSchemaService()` resolves `undefined` to use the built chunk.

`createSchemaHold()`, with `DruxtSchema` from `@druxt/schema/generator` as its generator, takes the place of 1.x's `createSchemaRefresh()`.
