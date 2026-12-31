---
'@druxt/entity': patch
---

fix(#982): a `DruxtField` outside an entity renders the new value when the Druxt store gets a newer copy of it.

A field in a view's fields row kept its old value after the view read again, such as after `clearCache()`. So did a field beside a form that saved its entity. The field keeps its value while the store has no copy, and until the new value is there. A link to the entity follows its path in the same way.
