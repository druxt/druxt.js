---
'@druxt/breadcrumb': major
---

feat(#982)!: `DruxtBreadcrumbMixin` is gone.

A wrapper declares `druxtBreadcrumbProps` and calls `useDruxtBreadcrumb()`. The main model is `modelValue` only. The crumbs a wrapper writes to `useDruxtBreadcrumb().model` render in the browser until the trail is read again, as on 1.x.
