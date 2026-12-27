---
'@druxt/entity': patch
---

fix(#982): a standalone `<DruxtField>` and `useDruxtField()` leave out a built-in English label for an entity in another language.

A base field without a label from Drupal, such as a user's `name`, had its English label there. Inside its entity it had none. The entity's language is now read with the field when the label depends on it.
