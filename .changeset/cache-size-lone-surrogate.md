---
'druxt': patch
---

fix(#1110): the server cache counts a response whose text has half of a surrogate pair at its full size against `cache.maxSize`.
