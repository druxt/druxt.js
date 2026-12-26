---
'@druxt/client': major
---

feat(#979)!: `getIndex(type)` and `auth.getUser()` answer `undefined` instead of `false`, and `addHeaders()` returns nothing.

The JSON:API index is read once for each client. On 1.x, clients built separately for one Drupal shared it in memory, and now they don't. On a server with the `cache` option set, they share the answer through the server cache once one of them has it.
