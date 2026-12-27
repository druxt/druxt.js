---
'@druxt/views': major
---

feat(#982)!: add `@druxt/views`, the views module for Nuxt 4, in place of `druxt-views`.

`DruxtView`'s `v-model` is the results, and `v-model:filters`, `v-model:sort` and `v-model:page` are its state. `viewId` is required, with or without a `uuid`. The store's `flushResults()` takes no `hash`.

BREAKING CHANGE: install `@druxt/views` in place of `druxt-views`.
