---
'@druxt/entity': minor
---

feat(#982): a reference whose targets span types, such as a `dynamic_entity_reference` field, includes by its field name, with a sparse fieldset for each type its storage allows.

`useDruxtEntity()` gives a wrapper `related(field)`, a relationship's targets from the document or the store whatever their type, and `loadRelated(field)`, which fetches only those neither holds.
