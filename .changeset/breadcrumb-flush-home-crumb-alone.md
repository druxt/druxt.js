---
'@druxt/breadcrumb': major
---

feat(#982)!: a breadcrumb shows the home crumb alone while it looks its trail up again after the router's routes are flushed, as a sign-in or a sign-out flushes them. 1.x kept the crumbs until the answer arrived.

A flush of one path does the same for a trail with that path in it. The crumb of a page above the current one is gone until its lookup answers.

A breadcrumb given its crumbs by `v-model` keeps them, and doesn't look anything up.
