---
'@druxt/core': minor
---

feat(#980): `DruxtAuthLogin` takes the `strategy` prop of druxt-auth 0.x again.

`drupal-password` shows the password form alone, on a site with `auth.password`. `drupal-authorization_code` shows Drupal's own sign-in, with the username and password form beside it when `auth.credentials` is on. Without the prop, the form offers each sign-in the site has. A wrapper with the strategy in its name replaces the form again, before `DruxtAuthLoginDefault`: `DruxtAuthLoginDrupalAuthorizationCode` or `DruxtAuthLoginDrupalPassword`. The wrapper's `capabilities` has 0.x's `credentials` and `resetPassword` beside `password` and `drupal`.
