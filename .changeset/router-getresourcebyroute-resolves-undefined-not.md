---
'@druxt/router': major
---

feat(#982)!: `getResourceByRoute()` resolves `undefined`, not `false`, for a route with no entity.

`get()`, on the router class and on the store, returns `redirect` as `undefined` when there is none. `setRedirect()` takes a path or `undefined`. `DruxtRouterData`'s `label` and `redirect` are optional.
