---
'@druxt/core': patch
---

fix(#980): a save with `auth.exposeToken` and `auth.passwordSession` goes through the proxy with no CSRF token.

Drupal asks a write that brings its session cookie for a CSRF token, so it answered each such save with a 403. The proxy now leaves that cookie off a request with the browser's own access token, as it does when the site's server has the token. A request that sends its own `X-CSRF-Token` header keeps the cookie.
