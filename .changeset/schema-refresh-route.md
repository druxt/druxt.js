---
'@druxt/schema': minor
---

feat(#982): the server render and the browser both read a regenerated schema.

The browser requests the site's schema route, `GET /api/_druxt/schema/:id`, only once the server has seen a cache clear. In 1.x the route was `/_druxt/schema/:id`. When the server starts with another `baseUrl` than its build had, as a container often does, it regenerates at start and never serves schemas read from another Drupal. A regeneration that fails stands for a minute, so a Drupal that is down is not read again on every request, and the schema held before it keeps serving.
