---
'@druxt/core': patch
---

fix(#980): `loginWithDrupal()` asks Drupal to close a session the site still has open, as druxt-auth 0.x's change of strategy did.

On a site with `auth.passwordSession` or `auth.credentials`, such a session is left when Drupal does not answer a sign-out. The next visitor could then sign in on Drupal's own page while the site's proxied Drupal pages went on as the last one. The site now asks Drupal to close it before the visitor leaves for Drupal, and goes on with the sign-in if Drupal does not answer that request either.
