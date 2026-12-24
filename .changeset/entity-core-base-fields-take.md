---
'@druxt/entity': minor
---

feat(#982): the core base fields take Drupal's labels, by entity type, in forms and in views.

A view now shows a base field's label, such as "Authored by", where its display shows the label and Drupal doesn't give its text. Until 2.1.0, a view shows none on a page in another language than English. `author` and `media_thumbnail` render as Drupal does, and a feed's formatters do not render anything.
