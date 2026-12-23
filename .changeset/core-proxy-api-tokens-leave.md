---
'@druxt/core': minor
---

feat(#980): with `proxy.api` on, the tokens leave JavaScript.

The token route keeps them in `httpOnly` cookies on the site's host, `Secure` on an https site. The proxy sends the access token to Drupal as the `Authorization` header. The browser reads only `druxt.auth.session`, the token's expiry. The authorization code grant and the refresh go through the token route, `POST /api/_druxt/auth/token`, too, and `POST /api/_druxt/auth/logout` signs out. Both routes take requests from the site's own pages only.
