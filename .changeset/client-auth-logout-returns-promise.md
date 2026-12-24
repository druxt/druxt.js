---
'@druxt/client': minor
---

feat(#979): `auth.logout()` returns a promise.

With `auth.session` and a `logoutUrl`, it posts to that route first and forgets the session only once the route returns a 2xx. When the route fails, it rejects with the request's error and the session is kept. Without a `logoutUrl` no route is called and the server's cookies stay, so set one. A logout that succeeds ends the session, even one a sign-in stored while the route ran, and a sign-in or refresh still waiting does not store anything. The next sign-in starts a new session.
