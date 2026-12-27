---
'@druxt/schema': minor
---

feat(#982): the server render and the browser both read a regenerated schema.

The browser requests the site's schema route, `GET /api/_druxt/schema/:id`, only once the server has seen a cache clear. In 1.x the route was `/_druxt/schema/:id`.

A container often starts with another `baseUrl` than its build had. The server then clears the schemas at start, and regenerates each one when a page first needs it. It never serves a schema that it regenerated from another Drupal. While it can't read its own Drupal, it serves the schemas from the build.

A regeneration that fails stands for a minute, so a Drupal that is down is not read again on every request, and the schema held before it keeps serving.
