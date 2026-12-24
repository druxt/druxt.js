---
'@druxt/entity': minor
---

feat(#982): an image's `src` and a file's link resolve through `resolveFileUrl()`.

With `proxy.files` on, they stay on the site. Otherwise they're absolute on `druxt.filesUrl` or `druxt.baseUrl`, as on a static build, so an image no longer requests a file only Drupal serves from the site's own origin. Development notes a rewritten URL in the Druxt DevTools tab.
