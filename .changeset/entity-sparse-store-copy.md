---
'druxt-entity': patch
---

fix(#1149): a rendered entity keeps its content when a collection fetched with fewer fields stores it during the fetch that follows a cache clear.

A module that fetches a collection of IDs and renders a `DruxtEntity` for each one no longer gets a render error from its wrappers after `druxt/clearCache`. In `nuxt dev`, that error replaced the page with Nuxt's error page.
