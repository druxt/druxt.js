---
'@druxt/site': minor
---

feat(#982): one module installs `@druxt/core`, `@druxt/schema`, `@druxt/router`, `@druxt/entity`, `@druxt/views`, `@druxt/menu`, `@druxt/breadcrumb` and `@druxt/blocks`, turns the file proxy on, and adds a default layout, the whole site from `DruxtSite`, when the site has no layouts of its own.

`DruxtSite` renders the theme's regions as `DruxtBlockRegion`s, in a slot each, with the page in the content region through the theme's main block.
