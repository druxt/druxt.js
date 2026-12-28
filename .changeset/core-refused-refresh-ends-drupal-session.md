---
'@druxt/core': patch
---

fix(#980): a refresh that Drupal refuses ends the Drupal session with the tokens in the browser too, as in druxt-auth 0.x.

With `auth.passwordSession` and `auth.exposeToken`, or without `proxy.api`, such a refresh signed the visitor out of the site and left them signed in to Drupal's own pages. The token route now closes that session. A Drupal session that a newer sign-in opened meanwhile is left alone. The route takes such a refresh from the site's own pages only, as it does a sign-in.
