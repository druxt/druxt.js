---
'druxt-router': minor
---

fix(#1137)!: `DruxtRouter` reports a route error to Nuxt when `druxt.router.middleware` is `false`.

A missing or forbidden path renders Nuxt's error page with its HTTP status, and `nuxt generate` records the route as failed. A site that drew route errors through `DruxtRouter`'s `default` slot with the middleware off now gets Nuxt's error page.
