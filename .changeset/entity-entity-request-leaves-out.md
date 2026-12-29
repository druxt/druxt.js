---
'@druxt/entity': minor
---

feat(#982): an entity's request leaves out an include its bundle can't answer, by the fields JSON:API Extras lists or disables.

Without JSON:API Extras, every include is sent, as 1.x sent it. On a 400, the entity is read again without the includes Druxt can't confirm from a display. The refusal is remembered for its type until the process ends. If Drupal still answers 400, it is read again without any include. The server logs each refusal with `DRUXT_E04004`.
