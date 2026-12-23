---
'@druxt/client': major
---

feat(#979)!: `getIndex(type)` and `auth.getUser()` answer `undefined` instead of `false`, and `addHeaders()` returns nothing.

The JSON:API index is read once for each client. Clients built separately for one Drupal don't share it in memory, as they did on 1.x. On the server they still share the request, through the server cache.
