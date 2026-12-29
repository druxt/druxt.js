---
'@druxt/schema': patch
---

fix(#982): a cache clear that the storage refused is tried again on the next request, and the schemas are then regenerated.

Before, the server took such a clear as done, and kept the schemas from before it until the next clear.

Clears that arrive at one server at one time move the stored count on one after the other. On a storage over a network, a late write could put the count back, and schemas from before a clear were then served again. This order is each server's own. Servers that share a storage, cleared at one time, can still write out of order.
