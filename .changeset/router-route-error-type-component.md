---
'@druxt/router': major
---

feat(#982)!: a route's `error`, `type`, `component`, `label`, `props` and `redirect` are absent (`undefined`) rather than `false` when the route has none, so `route.error?.statusCode` and `route.props?.langcode` narrow in TypeScript.

`getRedirect()` and the store's `redirect` are `undefined` when there is no redirect, and `useDruxtRouterEntity()` gives `undefined` until the entity loads. A check written as `=== false` must become `!value`. A check written as `!== false` must become a truthy check, `if (value)`. With `undefined`, a `!== false` check is always true and goes on to read a property.
