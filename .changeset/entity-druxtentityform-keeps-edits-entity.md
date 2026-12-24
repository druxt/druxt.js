---
'@druxt/entity': minor
---

feat(#982): `DruxtEntityForm` keeps its edits in the entity's draft in core's edit store.

An inline editor's change then shows in the form, and the form's change shows in the editor. The form saves through the draft's destination with its own client. Its props, events, `v-model`, `v-model:errors` and `useDruxtEntityForm()` are unchanged.
