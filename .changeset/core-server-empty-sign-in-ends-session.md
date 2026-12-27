---
'@druxt/core': patch
---

fix(#980): a password sign-in with an empty field ends the Drupal session the site opened for the last one.

A site with `druxt.auth.passwordSession` or `druxt.auth.credentials` answers such a sign-in with a 400, as before. The browser is now signed out of Drupal too, as it is after a wrong password. A Drupal session the site did not open stays as it is.
