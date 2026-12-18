---
'druxt': patch
---

fix(#1016): `cache.maxSize` limits each cache area as a whole, shared by every `X-Consumer-ID`, and no longer limits each consumer separately.

A site with one consumer isn't affected. A site with several consumers may need a larger `cache.maxSize` to keep its hit rate.
