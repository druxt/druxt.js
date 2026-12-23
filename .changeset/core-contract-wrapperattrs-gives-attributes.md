---
'@druxt/core': minor
---

feat(#980): a contract's `wrapperAttrs()` gives attributes, such as classes, to the root of a wrapper with one root element.

`DruxtWrapper` joins those classes to the site's, each once. An `id` or a `style` the site sets replaces the module's whole. It takes them as its `moduleAttrs` prop, apart from the site's, and when the module renders no children, it doesn't render an element for them.
