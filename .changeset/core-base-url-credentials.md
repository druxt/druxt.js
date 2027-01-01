---
'@druxt/core': patch
---

fix(#980): the build stops with `DRUXT_E01012` when `druxt.baseUrl` has a user name and password in it.

Nuxt writes `druxt.baseUrl` into every page, and Node and browsers refuse to request such a URL. For a Drupal behind HTTP authentication, set an `Authorization` header in `druxt.headers`, which every page contains too.
