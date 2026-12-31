---
'@druxt/entity': minor
---

feat(#982): in a view, each item is its own element with the item's classes, a `<div>` in a single-value field and an `<li>` in a multi-value one.

This stops values from running together on a production page with no Druxt CSS. The item's text, link, time or image sits inside it without the classes.
