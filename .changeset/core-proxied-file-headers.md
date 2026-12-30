---
'@druxt/core': patch
---

fix(#980): `proxy.files` serves a file with `X-Content-Type-Options: nosniff`, and an HTML, XML or SVG file in a sandbox.

Those types get a `Content-Security-Policy` of `sandbox`, as the logo and favicon from Drupal's settings do. A visitor who opens such a file's URL on the site sees it with its own styles, and its scripts don't run. The policy is for those types alone, and an SVG that a page shows as an image displays as before.
