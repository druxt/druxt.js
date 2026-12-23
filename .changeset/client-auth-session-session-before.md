---
'@druxt/client': minor
---

feat(#979): with `auth.session`, the session before is in the site's cookies, which the site's proxy adds until the sign-in at `tokenUrl` answers.

Druxt's Nuxt module doesn't start a sign-in while a session is held. A session signed in within `auth.refresh.grace` of the last session's refresh still refreshes on its own.
