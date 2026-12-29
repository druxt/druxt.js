---
'@druxt/schema': patch
---

fix(#982): a cache clear that the storage refused is tried again on the next server render or schema request. A request for an asset doesn't try it.

Each schema then regenerates the first time a page needs it. One that can't be regenerated stays as it was before the clear. Before, the server took a refused clear as done, and kept the old schemas until the next clear.

Clears that arrive at one server at one time move the stored count on one after the other. On a storage over a network, a late write could put the count back. This order is each server's own: servers that share a storage can still write out of order.
