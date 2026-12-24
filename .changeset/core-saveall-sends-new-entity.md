---
'@druxt/core': minor
---

feat(#980): `saveAll()` sends a new entity only while its draft is held by an editor. One that nobody holds is left out. Named in `keys`, or let go during the batch, it is reported as `skipped: 'unheld'`.

A save that a cache clear overtook publishes nothing to the core store. Two `saveAll()` calls that overlap send each draft once, unless `keys` names it. A draft named there can be sent again, even when it is `staged`.
