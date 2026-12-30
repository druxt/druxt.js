---
'@druxt/core': patch
---

fix(#980): a sign-out clears Drupal's session cookie from the browser when Drupal can't be reached or answers with an error.

With `auth.passwordSession` or `auth.credentials`, the cookie and the logout token stayed in the browser, and Drupal's own pages on the site went on as that visitor. The sign-out route now clears both, and still answers 204. So does the token route when Drupal refuses a refresh. Drupal keeps the session itself until it expires. The server logs a sign-out whose session Drupal did not close.
