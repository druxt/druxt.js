---
'@druxt/entity': major
---

feat(#982)!: a `visually_hidden` label from Drupal renders with `druxt-field__label--hidden`, so screen readers read it, where it used to render as a visible label.

It hides itself with an inline `style`. A site with a strict Content Security Policy hides it with a style of its own, on the class while `druxt.classes` writes it. Drupal's `hidden` label renders nothing in a view, and a form still labels its control. A date range is one item with a `<time>` for each end, joined by an en dash unless the formatter sets a separator. It has one `<time>` when its `from_to` shows one end or both ends are equal.

A view's label is a `<span>`, where 1.x wrote `<strong>Label:</strong>`.
