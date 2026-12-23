---
'@druxt/client': minor
---

feat(#979): `auth.logout()` returns a promise.

With `auth.session`, it posts to `logoutUrl` first and forgets the session only once that route returns a 2xx. Otherwise it rejects with the request's error and the session is kept. A logout that succeeds ends the session, even one a sign-in stored while the route ran, and a sign-in or refresh still waiting does not store anything. The next sign-in starts a new session.
