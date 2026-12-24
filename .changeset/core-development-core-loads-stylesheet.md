---
'@druxt/core': minor
---

feat(#980): in development, core loads a stylesheet for the inline create action and `DruxtDebug`, with ten `--druxt-*` tokens a site overrides on `:root`.

Its colours follow the page's colour scheme, light unless the page declares `color-scheme: dark`, never the reader's system preference alone. Entities, entity forms and fields are also dark inside an element with `data-theme="dark"`.
