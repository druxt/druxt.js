---
'@druxt/core': patch
---

fix(#980): `saveAll(keys)` answers `skipped: 'missing'` for a key that had no draft as the batch began, though an editor opened one while an earlier draft was written.

The batch sent that draft before, with whatever the editor had typed so far. It stays unsent now, with its edits.
