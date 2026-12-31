---
'@druxt/client': minor
---

feat(#979): `auth.logout()` returns a promise.

With a `logoutUrl`, it posts to that route first. When the route fails, it rejects with the request's error.

- With `auth.session`, the session is forgotten only once the route returns a 2xx. Without a `logoutUrl` the server's cookies stay, so set one.
- With the tokens in the browser, the route ends a Drupal session the site's server opened, as druxt-auth 0.x's sign-out did. The tokens are forgotten even when it fails.

A logout that succeeds ends the session, even one a sign-in stored while the route ran. A sign-in or refresh still waiting does not store anything. The next sign-in starts a new session.
