---
'@druxt/entity': minor
---

feat(#982): an entity's request leaves out an include its bundle can't answer, a disabled field or a wrapper's include of a field the bundle lacks.

On a 400, the entity is read again without its includes, and the server logs `DRUXT_E04004`.
