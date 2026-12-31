---
'@druxt/core': minor
---

feat(#980): in development, core loads a stylesheet for the inline create action and `DruxtDebug`, with ten `--druxt-*` tokens a site overrides on `:root`.

Its colours follow the page's `color-scheme`, and are light on a page that declares none. The reader's system preference counts only on a page that declares `light dark`. Entities, entity forms and fields are also dark inside an element with `data-theme="dark"`.
