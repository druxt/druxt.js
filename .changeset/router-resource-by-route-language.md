---
'druxt-router': patch
---

fix(#1118): `this.$druxtRouter().getResourceByRoute(route)` returns the resource in the route's language, and no longer in the default language.

A route that `getRoute()` returns for a path under a language prefix has that language's langcode as `route.prefix`. Pass the route straight to `getResourceByRoute()`.
