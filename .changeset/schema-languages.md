---
'@druxt/schema': minor
---

feat(#982): schemas are built per language, with Drupal's own labels and suffixes for each.

The build reads each language's display and field config under its URL prefix, the default language's too, as 0.13.0 did. A language served with no prefix gets its own, under the empty prefix.

A language's schema is kept only where Drupal translates something in it. The store keys schemas by prefix, `get()`, `useDruxtSchema()` and `$druxtSchema.import()` take one, and the refresh route answers `/api/_druxt/schema/:prefix/:id` for a prefix the site has. A language's own schema that fails to load gives the default language's. A default language set as the site starts has its built schemas. 1.x's label helpers, such as `getLabels()`, are gone: `getSchemaById(id, { langcode })` gives the language's whole schema.
