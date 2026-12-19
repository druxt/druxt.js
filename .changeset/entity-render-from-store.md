---
'druxt-entity': minor
---

feat(#1019)!: a rendered entity follows its resource in the store, and a save shows everywhere the entity renders, a view's rows included.

Unsaved edits stay on their component until a save or a Reset. Its `dirty` property says whether there are any. It stays `false` for a form bound with `v-model` and for a new entity before its first save. The component's own `entity`, read through a `ref`, is the stored entity without those edits.

After `druxt/clearCache` the entity keeps its content and fetches again.

A site that fetched again after a save can remove that. A wrapper's `entity` and `value` props include the edits. Without unsaved edits, both are new objects when the stored entity changes. A change made in place counts as an unsaved edit.
