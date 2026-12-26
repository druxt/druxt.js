---
'@druxt/core': minor
---

feat(#980): `saveAll()` sends a new entity only when its draft is held by an editor as its turn in the batch comes. One that nobody holds is left out. Named in `keys`, or let go before its turn, it is reported as `skipped: 'unheld'`.

A save that a cache clear overtook publishes nothing to the core store. Two `saveAll()` calls that overlap send the same change once, unless `keys` names the draft. An edit made while a draft saves is a new change, so it can go in a second request. A draft named in `keys` gets the same checks as in `save()`, so it can be sent again, even when it is `staged`.
