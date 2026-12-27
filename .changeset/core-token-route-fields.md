---
'@druxt/core': patch
---

fix(#980): without a session on the server, the token route's response has the token fields of Drupal's answer alone.

They are `access_token`, `refresh_token`, `token_type`, `expires_in` and `scope`. This applies with `auth.exposeToken`, or without `proxy.api`.
