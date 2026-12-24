---
'@druxt/core': minor
---

feat(#980): a module with `wrapperAttrs()` keeps its element around content even when the hook returns no attributes.

Its structure then never depends on a setting such as `druxt.classes`. A class the site sets on the module or on `DruxtWrapper` itself keeps the element, as before.

With the `wrapper` prop, the module has an element of its own, and the attributes set on the module are on that element alone. `ctx.ownElement` tells a wrapper so.
