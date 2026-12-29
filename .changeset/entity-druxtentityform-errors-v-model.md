---
'@druxt/entity': minor
---

feat(#982): `DruxtEntityForm`'s errors are `v-model:errors`, a new array for each save, and each reaches the field it names, when the form display has that field.

A failure that doesn't identify a field of the form display shows as the form error. Its text is the standard one for the response's status, or `Request failed`, and never Drupal's detail.

Reset restores the entity as it was loaded or last saved, and a value from the parent as the parent gave it. New entities of one type each have their own data, and a form keeps its edits when an input other than the type, the uuid or the language changes. Another language is another translation, which the form loads.
