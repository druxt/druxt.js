---
'@druxt/core': patch
---

fix(#980): when two editors change the same field of a new entity, a value the second one has saved stays.

The second editor can open and save the entity before the save that created it answers. The first editor's value then replaced the saved one in both editors, as an unsaved edit. An editor that opens the entity again with `reset` starts afresh.
