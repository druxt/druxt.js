---
'druxt-router': patch
---

fix(#1118): `this.$druxtRouter.getResourceByRoute(route)` returns the resource in the route's language. Before, a translated route such as `/es/node/1` loaded the default language, with `?es` on the request.
