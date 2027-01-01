---
'@druxt/core': patch
---

fix(#980): `DruxtAuthLogin` tells a sign-in that is unavailable from a wrong password.

A 5xx answer, or none, as when Drupal cannot be reached, now shows "Sign-in is unavailable right now. Try again later." It asked the visitor to check the username and password before.
