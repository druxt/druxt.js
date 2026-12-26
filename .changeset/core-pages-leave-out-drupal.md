---
'@druxt/core': minor
---

feat(#980): the pages leave out Drupal's address when the browser has no use for it.

That is a static build with `static.files`, and without `hybrid` or `druxt.auth`. It is also a server with `proxy.api` and `proxy.files`, where `druxt.auth` is not set or has an `authorizeUrl`. `druxt.filesUrl` counts for the files in both. The page's `druxt.baseUrl` is then only the path Drupal is served under, and the browser's client takes the site's own origin. A `filesUrl` or an `authorizeUrl` stays as the site wrote it. The server still has the whole address.
