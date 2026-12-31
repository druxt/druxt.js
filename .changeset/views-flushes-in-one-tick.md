---
'@druxt/views': patch
---

fix(#982): each `DruxtView` that a flush names reads again when several flushes run in one tick, as on 1.x.

Only the last flush counted, so a view kept its rows after `clearCache()` when a flush of another view followed at once. A view that gets its results from a parent does not read again.
