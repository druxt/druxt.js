---
'@druxt/core': minor
---

feat(#980): `saveAll()` sends a new entity only while its draft is held by an editor, and reports one that nobody holds as `skipped: 'unheld'`.

A save that a cache clear overtook publishes nothing to the core store.
