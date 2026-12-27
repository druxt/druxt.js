---
'@druxt/core': patch
---

fix(#980): the proxy adds the session's access token to a path that only starts like one of Drupal's session routes.

`/session/token-data` is such a path, beside `/session/token`. The session routes, and any path below one, still go without the token.
