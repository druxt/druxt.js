---
'@druxt/core': patch
---

fix(#980): a page opened after a listing has all its fields, also when the listing's `DrupalJsonApiParams` instance has a flat key such as `fields[node--page]`.

It had only the listing's fields before. The store now reads the others from Drupal, as it does for a fieldset set with `addFields()`.
