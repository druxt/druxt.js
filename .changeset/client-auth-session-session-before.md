---
'@druxt/client': minor
---

feat(#979): with `auth.session`, the session before stays in the site's cookies until the sign-in at `tokenUrl` answers. Without a marker, the client sends `X-Druxt-Auth: none` meanwhile, and the proxy leaves those credentials off.

Druxt's Nuxt module doesn't start a sign-in while a session is held. A session signed in within `auth.refresh.grace` of the last session's refresh still refreshes on its own.
