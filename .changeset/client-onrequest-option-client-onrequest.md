---
'@druxt/client': minor
---

feat(#979): an `onRequest` option and `client.onRequest()` report each request's method, URL, status and duration, for logging and metrics.

They do not receive headers or bodies, and secret query values such as `token` and `code` are emptied from the URL. A URL that does not parse is replaced by a fixed text.
