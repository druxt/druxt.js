---
'@druxt/client': major
---

feat(#979)!: add `@druxt/client`, the JSON:API client split out of 1.x's `druxt` package, with no Vue, Nuxt or HTTP dependency.

BREAKING CHANGE: `DruxtClient` is imported from `@druxt/client`. The Axios instance and every `axios` option are gone, `axios.headers` among them: set headers in `headers`.
