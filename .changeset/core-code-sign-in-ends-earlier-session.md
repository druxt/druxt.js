---
'@druxt/core': patch
---

fix(#980): a sign-in by code ends the Drupal session the site opened for the sign-in before it, as druxt-auth 0.x's change of strategy did.

When the site's server holds the session, with `auth.passwordSession` or `auth.credentials`, a code sign-in cleared the last user's tokens and left their Drupal session open. Drupal's own pages went on as that user. The token route now closes that session, whether or not Drupal takes the code. So does a password sign-in without `auth.passwordSession`. A session that `auth.credentials` opened for the code closes only when that sign-in fails.

A sign-out that Drupal answers late also leaves a newer code sign-in's cookies alone.
