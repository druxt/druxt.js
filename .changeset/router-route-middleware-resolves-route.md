---
'@druxt/router': minor
---

feat(#982): the route middleware resolves a route from the store, then from the target page's prerendered payload, before it asks Drupal.

The store looks routes up by pathname, so a path with a query string or a trailing slash doesn't read the payload when its route is held. A prerender writes each page's route into its payload, so client navigation on a static build doesn't ask Drupal for a prerendered route.
