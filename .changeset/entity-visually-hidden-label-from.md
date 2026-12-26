---
'@druxt/entity': major
---

feat(#982)!: a `visually_hidden` label from Drupal renders with `druxt-field__label--hidden`, so screen readers read it, where it used to render as a visible label.

It hides itself with an inline `style`, so a site with a strict Content Security Policy defines the class's style itself. Drupal's `hidden` label still does not render anything. A date range is one item with a `<time>` for each end, joined by an en dash unless the formatter sets a separator. It has one `<time>` when its `from_to` shows one end or both ends are equal.
