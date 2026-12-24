---
'@druxt/core': minor
---

feat(#980): a module with `wrapperAttrs()` keeps its element around content even when the hook returns no attributes.

Its structure then never depends on a setting such as `druxt.classes`. This applies when the module renders through its wrapper, so not with `:wrapper="false"`, or with a default slot and no `wrapper` prop. A class the site sets on the module or on `DruxtWrapper` itself keeps the element, as before.

With a `wrapper` prop that sets a `component`, a `class`, a `style` or a value in `propsData`, the module has an element of its own. A value of `undefined` sets nothing. The attributes set on the module are on that element alone. `ctx.ownElement` tells a wrapper so.
