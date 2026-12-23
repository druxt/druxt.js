---
'@druxt/core': minor
---

feat(#980): `druxt.static` is the static mode, for a site served with no Drupal at run time.

Unset, it follows `nitro.static`, which `nuxt generate` sets. It switches the file URL rule and the prerender manifest together, and marks the build static in the public config, with `druxt.static.files` and `druxt.static.hybrid`, which `useDruxtStaticBuild()` reads. The build writes the manifest, `/api/_druxt/prerender.json`, listing the pages it generated and its redirect pages by source.
