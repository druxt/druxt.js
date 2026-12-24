---
'@druxt/entity': minor
---

feat(#982): `query.schema` defaults to `auto`: a view requests its display's fields and every field the site's wrapper components read, which the build finds in their source and writes to `#druxt/wrapper-fields`.

A wrapper that reads fields by a computed name requests every field. `true` and `false` work as before. In development, a wrapper's read of a field its request didn't fetch warns once with `DRUXT_E04003` and adds a Druxt DevTools note naming the wrapper, the field and the fix. `DruxtRouterEntity`'s warning for a route with no entity is `DRUXT_E04002`.
