---
'@druxt/core': patch
---

fix(#980): the site's logo and favicon, served from Drupal's decoupled settings, keep only the headers of the file's host that describe the file, such as `Content-Type` and `ETag`.

A header the site sets on its own answers, such as `Strict-Transport-Security`, stays as the site set it. The route always sets `Cache-Control` and `Content-Security-Policy` itself, and removes `Set-Cookie`.
