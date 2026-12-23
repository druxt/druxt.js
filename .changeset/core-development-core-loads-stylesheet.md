---
'@druxt/core': minor
---

feat(#980): in development, core loads a stylesheet for the inline create action and `DruxtDebug`, with ten `--druxt-*` tokens a site overrides on `:root`.

Its colours follow the page's colour scheme, light unless the page declares `color-scheme: dark` or a `data-theme="dark"` ancestor, never the reader's system preference alone.
