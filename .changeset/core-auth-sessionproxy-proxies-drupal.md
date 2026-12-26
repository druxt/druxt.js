---
'@druxt/core': minor
---

feat(#980): `druxt.auth.sessionProxy` proxies the five paths druxt-auth 0.x proxied for a Drupal session, for a site whose own code asks them.

With `proxy.api`, `/user/login`, `/user/logout` and `/user/password` are proxied for a `POST` with a `_format` query only, so a page at one of them still renders. A `POST` without one, such as the login form's before the page hydrates, gets a 303 back to the page. `/oauth/authorize` and `/session/token` are proxied for each method. The proxy sends them Drupal's session cookie, without the access token. For a module, `addDruxtProxy()` takes `'post'` as its third argument, to proxy a path for that method only.
