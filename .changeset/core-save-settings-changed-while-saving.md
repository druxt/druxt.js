---
'@druxt/core': patch
---

fix(#980): a draft opened with another destination, prefix or set of fields while a save of it runs is sent again by the next `saveAll()`.

A destination that takes a save without answering a resource left such a draft `staged`, so the new destination never got the edit. The draft is now `idle` with its edits, as one opened that way after the save.
