---
'@druxt/entity': minor
---

feat(#982): wrappers whose reads the build can't follow, or that are outside the site's root, request every field unless the site sets `query.fields` or `query.schema`.

An edited wrapper is read again in development. On hydration, an entity has the fields the server rendered, even when the store has merged more since. An entity the store can't answer, with no copy, is fetched once hydration ends. `loadRelated(field, fields)` fetches the fields a partial target lacks. A nested entity leaves out what its ancestor's request denied.
