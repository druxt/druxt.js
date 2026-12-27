---
'@druxt/core': minor
---

feat(#980): `druxt.auth.passwordSession` opens a Drupal session with the password sign-in, as druxt-auth 0.x's did, for a site that proxies Drupal's own pages.

The site's server opens it, before it asks for a token, and ends it at the sign-out. The browser gets Drupal's session cookie, and the logout token stays in an `httpOnly` cookie. A Drupal session already open in the browser refuses the sign-in: the error has `sessionInUse` set, and `DruxtAuthLogin` says to sign out of it. `auth.sessionLogout` names a route of the site's own on Drupal that ends such a session instead, with `auth.sessionLogoutMethod` and `auth.csrfToken`.

The proxy sends the token without Drupal's session cookie, so Drupal takes a save.
