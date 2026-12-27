---
'@druxt/entity': patch
---

fix(#982): a reference field in a form lists its candidates again when the entities it may reference change.

A form that moved to another bundle kept the choices of the bundle before, for a field with the same name in both. A choice from that list was then saved. The list, a refused read and a search now start again for the new targets, and a late answer for the ones before is dropped.
