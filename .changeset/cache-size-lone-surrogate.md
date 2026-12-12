---
'druxt': patch
---

fix(#1110): the server cache counts a response whose text holds half of a surrogate pair at its full size. Before, such a response counted a byte or two short against `cache.maxSize`.
