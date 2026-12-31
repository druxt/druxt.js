---
'@druxt/entity': minor
---

feat(#982): in development, and in production when a module requires them, the output has data attributes, unless `druxt.anchors` turns them on or off.

- An entity's root has `data-druxt-entity`, `data-druxt-type`, and `data-druxt-langcode` when Drupal gives the entity's langcode.
- Each field item has `data-druxt-field`, with `data-druxt-delta` on a multi-value field's items.
- A standalone field's root has the entity's attributes and the field's.
