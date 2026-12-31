---
'@druxt/core': patch
---

fix(#980): two modules that share one read each render, when the first leaves the page or moves to other inputs before the read ends.

Modules with the same key or watched inputs share a read, such as one view in a header and a footer. When the module that started the read left first, the other showed an error, or none of its content. It now takes the read over. A read that goes through Druxt's stores finds the answer there, so Drupal is asked once. This covers `DruxtEntity`, `DruxtField`, `DruxtView` and a site's own `useDruxtModule()` modules.
