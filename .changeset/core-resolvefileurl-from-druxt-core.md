---
'@druxt/core': minor
---

feat(#980): `resolveFileUrl()`, from `@druxt/core/files`, which doesn't import a framework, resolves a Drupal file URL for the site: on the site through `proxy.files`, else absolute on the new `druxt.filesUrl` or on `druxt.baseUrl`.

A static build marks itself in the public config, so its file URLs are absolute, and warns once with `DRUXT_E01002` when `proxy.files` is on.
