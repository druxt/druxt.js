---
'druxt-menu': patch
---

fix(#1101): reading the deprecated `items` computed property of `DruxtMenu` now prints a warning that links to its entry on the deprecations page. Use `model` instead. Wrapper components and scoped slots still receive `items`, and are not affected.
