---
'@druxt/core': patch
---

fix(#980): a draft opened with another destination, prefix or set of fields while a save of it runs is sent again by the next `saveAll()`.

A destination that takes a save without answering a resource left such a draft `staged`, so the new destination never got the edit. The draft is now `idle` with its edits, as one opened that way after the save.

Saves of one entity can also overlap, as when its draft is closed and opened again while the first runs. An answer to the first that comes last does not replace the second in the core store. The entity is flushed there, and its next read asks Drupal.
