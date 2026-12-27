---
'@druxt/core': patch
---

fix(#980): with `auth.credentials`, a browser that can't store the sign-in, such as one with its session storage full, doesn't open a Drupal session.

`useDruxtAuth().loginWithCredentials()` rejects before it sends the username and password.
