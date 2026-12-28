---
'@druxt/core': patch
---

fix(#980): a sign-out that Drupal answers late leaves a newer sign-in's session alone, as in druxt-auth 0.x.

With `auth.passwordSession` or `auth.credentials`, a visitor can sign in again in another tab before Drupal answers the sign-out. The late answer cleared the newer session's cookies and its logout token. It now changes none of them.
