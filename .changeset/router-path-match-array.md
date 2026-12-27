---
'@druxt/router': major
---

feat(#982)!: the wildcard route's `params.pathMatch` is an array of the path's segments, where 1.x gave one string.

It is absent on the front page. Read `useRoute().path` for the whole path.
