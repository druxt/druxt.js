---
'@druxt/entity': minor
---

feat(#982): an image's `src` and a file's link resolve through `resolveFileUrl()`.

A file in the proxied files directory stays on the site with `proxy.files` on a server, and a public file does with `druxt.static.files` on a static build. Otherwise a path is made absolute on `druxt.filesUrl` or `druxt.baseUrl`, so an image no longer requests a file only Drupal serves from the site's own origin. An absolute URL stays as Drupal gave it, and so does a path with neither origin to resolve on. Development notes a rewritten URL in the Druxt DevTools tab.
