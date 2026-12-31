---
'@druxt/entity': minor
---

feat(#982): wrappers whose reads the build can't follow, or that are outside the site's root, request every field unless the site sets `query.schema`. On a view, the entity's own fields in `query.fields` don't limit that request.

An edited wrapper is read again in development. On hydration, an entity has the fields the server rendered, even when the store has merged more since. An entity or a display the stores can't answer, with no copy, is fetched once hydration ends. A cache clear while an entity is read, such as a sign-in, brings one more read, also when Drupal refused the first. `loadRelated(field, fields)` fetches the fields a partial target lacks. A nested entity leaves out what its ancestor's request denied.
