---
'@druxt/core': minor
---

feat(#980): `druxt.auth.passwordSession` opens a Drupal session with the password sign-in, as druxt-auth 0.x's did, for a site that proxies Drupal's pages.

The site's server opens it, before it asks for a token, and asks Drupal to end it at the sign-out. The browser gets Drupal's session cookie, and the logout token in an `httpOnly` one.

An open Drupal session refuses the sign-in, unless the site opened it or can end it. The error has `sessionInUse` set, and `DruxtAuthLogin` says to sign out of it. `auth.sessionLogout` is the Drupal route that ends it, with `auth.sessionLogoutMethod` and `auth.csrfToken`.

With the tokens on the site's server, the proxy leaves Drupal's session cookie off, so Drupal takes a save. With `auth.exposeToken`, a save needs an `X-CSRF-Token`.
