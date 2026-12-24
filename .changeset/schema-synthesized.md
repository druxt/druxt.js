---
'@druxt/schema': minor
---

feat(#982): a content entity bundle with no stored display gets `default` view and form schemas built from its fields.

A vocabulary made in the UI is one such bundle. Each field has its field type's default formatter or widget, as Drupal renders and edits such an entity. The schema is marked `synthesized: true`. When a bundle has a stored display, that display is always used. A synthesized node or media form has only the bundle's fields: the built-in base fields are a vocabulary's name and description.
