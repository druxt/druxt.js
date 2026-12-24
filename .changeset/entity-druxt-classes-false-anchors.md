---
'@druxt/entity': minor
---

feat(#982): with `druxt.classes: false` and the anchors off, an entity's root and a standalone field's stay, a `<div>` with no attributes, so the structure is the same whatever the class policy.

`DruxtEntity` and `DruxtField` register sync, so neither renders inside an async wrapper instance. `DruxtEntityForm` and `DruxtEntityFormButtons` stay lazy. A form's code loads with the page that uses it.
