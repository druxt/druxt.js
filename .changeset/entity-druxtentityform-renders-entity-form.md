---
'@druxt/entity': minor
---

feat(#982): `DruxtEntityForm` renders an entity's form display and saves the entity as the signed-in user.

The save goes through the client, and the site's proxy with `proxy.api` on, with no token in the markup or the payload. To JSON:API, it sends a POST with every value of a new entity, and a PATCH with the changed values of one with an id. It then puts the saved entity in the store and emits `submit`, or emits `error` with Drupal's response, which is `undefined` when Drupal didn't answer.

For an empty required field, it emits `error` with its own `{ errors }`, before any request. A destination that stages the save emits `submit` with no entity.
