---
'@druxt/schema': major
---

feat(#982)!: `useDruxtSchema()` and the store's `get()` answer `undefined` when there is no schema.

BREAKING CHANGE: 1.x answered `false`. Test for a missing schema with `=== undefined`, or for a falsy value.
