---
'@druxt/core': patch
---

fix(#980): a sign-in that ends an earlier Drupal session clears that session's cookies from the browser when Drupal can't be reached or answers with an error.

This covers a sign-in that replaces the one before, by code or by password. It also covers a code that Drupal refuses, and a sign-in with an empty username or password. Drupal keeps the session itself until it expires. A newer sign-in's cookies stay when Drupal answers late.

With `auth.passwordSession` or `auth.credentials`, a password sign-in is still refused with `session_in_use` when Drupal does not close the session. The next one can then open its own.
