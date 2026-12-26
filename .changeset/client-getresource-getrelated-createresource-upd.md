---
'@druxt/client': major
---

feat(#979)!: `getResource()`, `getRelated()`, `createResource()` and `updateResource()` throw a `TypeError` naming an empty type. 1.x returned `false`.

`getResource()` and `getRelated()` throw one for an empty id too, and `getRelated()` for an empty related field name. 1.x returned `false` for each. `updateResource()` throws one for an empty id, where 1.x sent the PATCH to the type's URL. `createResource()` creates a resource that has no id, as before.
