---
'@druxt/entity': minor
---

feat(#982): in a view, a field that allows several values renders its items in `<ul class="druxt-field__items druxt-field__items--<field>">`, unless `file_table` renders them as a table.

Each item is an `<li>` with the item's classes, so a production page with no Druxt CSS shows a list. A form renders its widgets instead. An `<li>` is not rendered for an item that does not render anything, and a reference, image or file Drupal denies is one such item.
