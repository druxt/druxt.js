---
'@druxt/schema': minor
---

feat(#982): schemas are built per language, with Drupal's own labels and suffixes for each.

The build reads each language's display and field config under its URL prefix. A language's schema is kept only where Drupal translates something in it. The store keys schemas by prefix, `get()`, `useDruxtSchema()` and `$druxtSchema.import()` take one, and the refresh route answers `/api/_druxt/schema/:prefix/:id` for a prefix the site has.
