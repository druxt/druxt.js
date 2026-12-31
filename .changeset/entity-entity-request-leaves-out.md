---
'@druxt/entity': minor
---

feat(#982): an entity's request leaves out an include its bundle can't answer, by the fields JSON:API Extras lists or disables.

Without JSON:API Extras, every include is sent, as 1.x sent it. On a 400, the entity is read again without the includes Druxt can't confirm from a display. If Drupal still answers 400, or a display confirms every include, it is read again without any include.

Once the entity is read, Druxt remembers a refusal of unconfirmed includes for its type and its includes, until the process ends. A refusal of confirmed includes alone isn't remembered, and the next read of that type sends them again. The server logs each refused list of includes once, with `DRUXT_E04004`.
