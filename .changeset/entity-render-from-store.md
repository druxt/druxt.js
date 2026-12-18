---
'druxt-entity': minor
---

feat(#1019)!: a rendered entity follows its resource in the store, and a save shows everywhere the entity renders, a view's rows included.

Unsaved edits stay on the component they were made in until a save or a Reset. The component's `dirty` property says whether there are any. It stays `false` for a form bound with `v-model` and for a new entity. The component's own `entity`, read through a `ref`, is the stored entity without those edits.

After `druxt/clearCache` the entity keeps its content and fetches again.

A site that fetched again after a save can remove that. A wrapper gets a new `entity` and `value` object, edits included, when the stored entity changes. A change made to it in place counts as an unsaved edit.
