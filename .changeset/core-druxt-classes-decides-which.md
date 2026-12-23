---
'@druxt/core': minor
---

feat(#980): `druxt.classes` decides which of Druxt's classes the default output has: `true` for every class, the default, `false` for none, giving bare semantic markup, or the parts and modifiers to keep.

A plugin rewrites them with `defineDruxtClasses()`, which runs on the server and in the browser alike. The naming rules and `resolveDruxtClasses()` are in `@druxt/core/classes`, which doesn't import a framework, so a later adapter for another framework reuses them.
