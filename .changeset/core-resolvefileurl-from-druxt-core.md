---
'@druxt/core': minor
---

feat(#980): `resolveFileUrl()`, from `@druxt/core/files`, which doesn't import a framework, resolves a Drupal file URL for the site: on the site through `proxy.files`, else absolute on the new `druxt.filesUrl` or on `druxt.baseUrl`.

A static build marks itself in the public config, so its file URLs are absolute, and it warns once with `DRUXT_E01002` when `proxy.files` is on. With `druxt.static.files` there is no warning, and a public file's URL stays on the site.

A Drupal served under a path, such as `/drupal`, writes that path into a file's URL. The file's URL on the site is the one without it.
