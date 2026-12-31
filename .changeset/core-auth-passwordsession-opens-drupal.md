---
'@druxt/core': minor
---

feat(#980): `druxt.auth.passwordSession` opens a Drupal session with the password sign-in, as druxt-auth 0.x's did, for a site that proxies Drupal's own pages.

The site's server opens it, before it asks for a token, and asks Drupal to end it at the sign-out. The browser gets Drupal's session cookie, and an `httpOnly` cookie has the logout token.

A Drupal session already open in the browser refuses the sign-in, unless the site opened it or can end it. The error has `sessionInUse` set, and `DruxtAuthLogin` says to sign out of it. `auth.sessionLogout` is the Drupal route that ends it, with `auth.sessionLogoutMethod` and `auth.csrfToken`.

The proxy sends the token without Drupal's session cookie, so Drupal takes a save.
