---
'@druxt/core': patch
---

fix(#980): two modules that share one read each render, when the first leaves the page or moves to other inputs before the read ends.

Modules with the same inputs share a read, such as the same entity on two pages of a transition, or one view in a header and a footer. When the module that started the read left first, the other showed an error, or none of its content. It now takes the read over, and finds the answer in the store, so Drupal is asked once. This covers `DruxtEntity`, `DruxtField`, `DruxtView` and a site's own `useDruxtModule()` modules.
