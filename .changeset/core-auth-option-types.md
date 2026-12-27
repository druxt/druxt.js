---
'@druxt/core': patch
---

fix(#980): the type of `druxt.auth` takes `login: true` and a `scope` list, as the build reads them.

A typed `nuxt.config.ts` that writes either one now passes its typecheck.
