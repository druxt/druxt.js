---
'@druxt/views': patch
---

fix(#982): each `DruxtView` on the page reads again when several flushes run in one tick, as on 1.x.

Only the last flush counted, so a view kept its rows after `clearCache()` when a flush of another view followed at once.
