---
'@druxt/compat': minor
---

feat(#984): the site-level shims of 1.x are available.

`this.$store` has a Vuex-like API over the Pinia stores. `this.$druxt.settings` answers with the client's options and each module's settings. Nuxt 2's `fetch()` and `head()` options work. The 1.x package names, their deep component paths and `vuex` resolve to compat's aliases. `:value` and `@input` on a Druxt tag compile as the 2.x model. On a site with `druxt.auth`, druxt-auth 0.x's `$auth` works over `useDruxtAuth()`, and a page's `middleware: 'auth'` runs the `druxt-auth` guard.
