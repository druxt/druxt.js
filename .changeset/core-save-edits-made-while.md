---
'@druxt/core': minor
---

feat(#980): a save and the edits made while it runs don't overwrite each other.

A discard during a write clears the edits and leaves the draft `saving` until the write ends, so a new entity is never sent twice. A draft edited while a destination took it is not `staged`, and the next `saveAll()` sends the edits it has. A draft set back to what Drupal holds has no edit to send, and the destination keeps what it took. A field set back to its old value while Drupal saved it stays an edit.
