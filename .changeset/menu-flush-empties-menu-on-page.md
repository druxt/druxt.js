---
'@druxt/menu': major
---

feat(#982)!: a menu on the page is empty while it reads again after its store is flushed, as a sign-in or a sign-out flushes it. 1.x kept the links until the answer arrived.

The links one visitor could see are then never shown to the next. A menu given its items by `v-model` keeps them, and doesn't read again.
