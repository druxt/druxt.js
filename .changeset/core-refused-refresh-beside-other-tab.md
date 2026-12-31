---
'@druxt/core': patch
---

fix(#980): tabs that refresh one sign-in together keep its Drupal session when one of them succeeds, whichever of Drupal's answers comes first.

Drupal answers one of them and refuses the others. With `auth.exposeToken`, or without `proxy.api`, a refusal that came first ended the Drupal session of `auth.passwordSession` or `auth.credentials`. The visitor stayed signed in on the site, and Drupal's own pages showed them signed out.
