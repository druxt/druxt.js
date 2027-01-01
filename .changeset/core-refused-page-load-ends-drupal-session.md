---
'@druxt/core': patch
---

fix(#980): a page load whose refresh Drupal refuses ends the Drupal session beside the tokens.

With `auth.passwordSession` or `auth.credentials`, such a page signed the visitor out of the site and left the browser signed in to Drupal. Drupal's own pages on the site still opened as that visitor. The server render now asks Drupal to close the session, and clears its cookies with the page, as the token route does. A newer sign-in's cookies stay.
