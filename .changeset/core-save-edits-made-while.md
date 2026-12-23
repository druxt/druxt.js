---
'@druxt/core': minor
---

feat(#980): a save and the edits made while it runs don't overwrite each other.

A discard during a write clears the edits and leaves the draft `saving` until the write ends, so a new entity is never sent twice. A draft edited while a destination took it is sent again by the next `saveAll()`, and a field set back to its old value during a save stays an edit.
