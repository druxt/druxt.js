---
'@druxt/core': minor
---

feat(#980): a contract's `wrapperTag` names the element `DruxtWrapper` renders for the module's root, `div` when not set. It applies when the contract has `wrapperAttrs()`. A site's wrapper with a root of its own renders that root.

`druxt.classes` has a `form` part for a form's classes, with the `form` and `widget` elements, and core's development stylesheet styles the form.
