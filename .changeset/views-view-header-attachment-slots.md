---
'@druxt/views': major
---

feat(#982)!: `DruxtView` has no `header`, `attachments_before` and `attachments_after` slots, and renders no header area or attachment display of a view.

A site that showed them writes that markup in its wrapper component, or in the view's default slot, from the `view` it is handed.
