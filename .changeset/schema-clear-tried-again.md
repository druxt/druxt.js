---
'@druxt/schema': patch
---

fix(#982): a cache clear that the storage refused is tried again on the next request, and the schemas are then regenerated.

Before, the server took such a clear as done, and kept the schemas from before it until the next clear.
