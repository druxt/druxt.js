---
'@druxt/core': minor
---

feat(#980): `/api/_druxt` holds Druxt's own server routes, which answer before the proxy.

The path is `DRUXT_API_BASE` from `@druxt/core/routes` and `@druxt/core/kit`. A Drupal that serves JSON:API at `/api` keeps its routes. The proxy sends Drupal no path under `/api/_druxt`, and answers 404 for one that no Druxt route takes, such as a `GET` to a `POST` route.
