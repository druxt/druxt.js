---
'@druxt/core': patch
---

fix(#980): `auth.sessionLogout` ends another person's Drupal session on the first sign-in, whatever logout token the browser kept.

A logout token left from an earlier session made that sign-in answer 409 before.
