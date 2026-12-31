---
'@druxt/compat': minor
---

feat(#984): the site-level shims of 1.x are available.

- `this.$store` has a Vuex-like API over the Pinia stores, and `vuex` gives the map helpers, which take names and functions.
- `this.$druxt.settings` answers with the client's options and each module's settings.
- Nuxt 2's `fetch()` and `head()` options work, with `fetchKey` and `fetchOnServer` as Nuxt 2 read them.
- The 1.x package names and their deep component paths resolve to compat's aliases. A site's component can render or extend one of the same name.
- `:value` and `@input` on a Druxt tag compile as the 2.x model.
- On a site with `druxt.auth`, druxt-auth 0.x's `$auth` works over `useDruxtAuth()`, and a page's `middleware: 'auth'` option runs the `druxt-auth` guard.
