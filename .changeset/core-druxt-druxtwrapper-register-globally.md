---
'@druxt/core': minor
---

feat(#980): `Druxt` and `DruxtWrapper` register globally and sync, so neither renders inside an async wrapper instance.

`DruxtDebug`, `DruxtAuthLogin` and a site's own `Druxt*` components stay lazy, unless the site registers one with `global: 'sync'`. Each lazy one loads with the page that uses it. A module with another name lists its wrappers in its own `components`, and those it imports statically load with the module.

A module renders its default output in place, as `DruxtWrapper` rendered it, when the site gives it neither a wrapper nor attributes and it has no root attributes of its own. The markup is the same, and a field's module instances fall from four to one. The entry chunk grows by the components it now contains, and the page loads fewer scripts.
