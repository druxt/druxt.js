---
'@druxt/entity': patch
---

fix(#982): `<DruxtEntity>` loads its `uuid` again when the parent clears `v-model`, also when it had loaded that entity before.

The parent's entity stayed on the page, because its difference from the loaded one was taken for an unsaved edit.

On a prerendered page, an edit is now known as one. Reading the entity again keeps it, and `dirty` is `true`. An edit set in place stays in the component it was made in, when two show the same entity. On any page, an edit made while the entity is read again is kept too.
