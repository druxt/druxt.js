---
'druxt': patch
'druxt-blocks': patch
'druxt-entity': patch
'druxt-menu': patch
'druxt-views': patch
---

fix(#940): a view, entity, block or menu shows the new language after a client-side language switch that comes while the previous fetch is still running.

A site with a patch that adds a `lang` watcher to `DruxtView` (druxt-views) or `DruxtEntity` (druxt-entity) can drop it.
