---
'@druxt/core': patch
'@druxt/router': patch
'@druxt/schema': patch
'@druxt/entity': patch
'@druxt/views': patch
'@druxt/menu': patch
'@druxt/breadcrumb': patch
'@druxt/blocks': patch
'@druxt/site': patch
---

fix(#980): a module's settings in the options of `@druxt/core`'s entry are used when the module is listed before core.

With `modules: ['@druxt/menu', ['@druxt/core', { baseUrl, menu: { source: 'linkset' } }]]`, the menu ignored its source. Every Druxt module did the same with its own settings, and the build ignored view pages, router and schema options too. The settings are now the same in any order. `installWithSettings()` in `@druxt/core/kit` does this for a module that builds on core.
