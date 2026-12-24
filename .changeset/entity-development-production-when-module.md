---
'@druxt/entity': minor
---

feat(#982): in development, and in production when a module requires them, the output has data attributes.

- An entity's root has `data-druxt-entity`, `data-druxt-type` and `data-druxt-langcode`.
- Each field item has `data-druxt-field`, with `data-druxt-delta` on a multi-value field's items.
- A standalone field's root has the entity's attributes, its langcode included, and the field's.
