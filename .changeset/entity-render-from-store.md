---
'druxt-entity': minor
---

feat(#1019)!: a rendered entity follows its resource in the store, and a save shows everywhere the entity renders, a view's rows included.

Unsaved edits stay on their component until a save or Reset. `dirty` says whether there are any, and stays `false` for a new entity before its first save. Its own `entity` is the stored entity without those edits, or a copy of the model when the store's copy is missing or has fewer fields.

After `druxt/clearCache` the entity keeps its content and fetches again.

A site's own fetch after a save can go. A wrapper's `entity` and `value` props include the edits. Without unsaved edits, both are new objects when the stored entity changes. A change in place counts as an unsaved edit.
