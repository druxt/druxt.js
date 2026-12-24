---
'@druxt/core': minor
---

feat(#980): a session cookie that doesn't decode, such as a bare `%`, counts as none, and the proxy doesn't add a bearer token from it.

Drupal's own session cookie is still sent. In the browser, a session marker cookie that doesn't decode reads as signed out. A JSON:API endpoint at or under `/api/_druxt`, with or without a language prefix, fails the build with `DRUXT_E01006`.
