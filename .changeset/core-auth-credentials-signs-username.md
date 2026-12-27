---
'@druxt/core': minor
---

feat(#980): `druxt.auth.credentials` signs a visitor in with a username and password through the authorization code grant, as druxt-auth 0.x's `drupal-authorization_code` strategy did. It doesn't need a password grant module or a secret.

`DruxtAuthLogin` shows its fields, and `useDruxtAuth().loginWithCredentials()` signs in from a site's own code. The site's server opens a Drupal session through `POST /api/_druxt/auth/session`. The browser then takes Drupal's authorize step at `/oauth/authorize` on the site's own origin. The proxy passes that request to Drupal with the session's cookie, and with no access token.

When Drupal sends the visitor back with an error, the callback says Drupal refused and closes the session.
