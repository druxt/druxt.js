---
'@druxt/entity': minor
---

feat(#982): `DruxtEntityForm`'s errors are `v-model:errors`, a new array for each save, and each reaches the field it names.

A failure that doesn't identify a field shows as the form error, the response's status text, never Drupal's detail. Reset restores the entity as it was loaded or last saved, and a value from the parent as the parent gave it. New entities of one type each have their own data, and a form keeps its edits when an input other than the type or uuid changes.

A form's instance has no `onSubmit()`, `onReset()` or `storedEntity`, and `useDruxtEntityForm()` gives `submit()` and `reset()`.
