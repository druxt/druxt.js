---
'@druxt/core': minor
---

feat(#980): a wrapper that declares `druxtRootless: true` renders inside the module's element, which has the module's classes and anchors and the site's attributes.

A wrapper with no root of its own then doesn't leave an attribute with nowhere to go. The module has that element when its contract has `wrapperAttrs()`, or when the site sets an attribute, or a listener other than `v-model`'s, on the module. An empty `class`, `style` or `id` doesn't count. A contract hook reads the resolved wrapper's name from `ctx.wrapper`, and the component registered under it, the site's when the site registers one, from `ctx.wrapperComponent`.
