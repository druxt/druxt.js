---
'@druxt/core': minor
---

feat(#980): the default output identifies what it renders with anchors, from `@druxt/core/anchors`, which doesn't import a framework: `data-druxt-entity`, `data-druxt-type`, `data-druxt-field` and `data-druxt-delta`, four frozen names, with `data-druxt-langcode` on an entity's root.

`findAnchor()` finds an element by them. `druxt.anchors` is `'dev'` by default, on in development and off in production. A module that calls `requireDruxtAnchors()` turns them on in production too, unless the site sets `false`.
