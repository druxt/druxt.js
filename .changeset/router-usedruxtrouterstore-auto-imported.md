---
'@druxt/router': minor
---

feat(#982): `useDruxtRouterStore()` is auto-imported.

`useDruxtRouter().route` is `undefined`, not `null`, when there is no route. A wrapper's `route` prop, `DruxtRouterWrapperProps.route`, is a `DruxtStoredRoute` and never `null`.
