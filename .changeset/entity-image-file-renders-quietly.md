---
'@druxt/entity': minor
---

feat(#982): an image or file renders quietly, as a reference label does.

When Drupal denies the file, it renders no output in place of an error. A reference rendered through its display, by `entity_reference_entity_view` or a formatter Druxt does not know, renders quietly too. When Drupal denies the entity, it does not render anything inside its item. When no item renders, the field renders no `<ul>`, unless it rendered before its references loaded, which leaves an empty `<ul>`. A `DruxtEntity` that renders no children renders no root element.
