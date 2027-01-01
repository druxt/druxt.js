---
'druxt-router': patch
---

fix(#1137): `DruxtRouter` reports a route error to Nuxt when `druxt.router.middleware` is `false`.

A missing or forbidden path renders Nuxt's error page with its HTTP status, and `nuxt generate` records the route as failed. A site that drew its route page's errors through `DruxtRouter`'s `default` slot with the middleware off now gets Nuxt's error page. A `DruxtRouter` embedded in another page still shows its errors inline.
