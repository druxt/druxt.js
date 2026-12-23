---
'@druxt/core': minor
---

feat(#980): the pages leave out Drupal's address when the browser has no use for it.

That is a static build with `static.files` and without `hybrid`, or a server with `proxy.api` and `proxy.files`, where no sign-in sends a visitor to Drupal. `druxt.filesUrl` counts for the files in both. The page then contains only the path Drupal is served under, and the browser's client takes the site's own origin. The server still has the whole address.
