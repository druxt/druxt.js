---
'druxt': patch
---

fix(#1016): `cache.maxSize` now limits each cache area as a whole. Before, the limit applied to each consumer separately, and a site whose requests send several `X-Consumer-ID` values could use several times the size it set.

A site with one consumer isn't affected. On a site with several consumers, they now share the limit, and the busiest consumers get the most room. Such a site may need a larger `cache.maxSize` to keep its hit rate. A cache area keeps at most 32 copies of one URL. Beyond that, it drops the least recently used one.
