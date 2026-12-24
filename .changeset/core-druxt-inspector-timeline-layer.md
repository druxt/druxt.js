---
'@druxt/core': minor
---

feat(#980): a Druxt inspector and a timeline layer are added to Vue DevTools, on a site with `@druxt/devtools` and `@vue/devtools-api` as dev dependencies.

The console prints the defaults in use, with any quiet errors in a group of their own. With Nuxt DevTools, it prints one line of counts instead. A module with no wrapper counts as a default there and isn't reported on the page. With `develMessages: 'inline'`, the page shows that message instead. A module's error is on the page with either value, unless it is quiet.

An unknown value, such as 1.x's `'indicator'`, warns once at build, naming `'devtools'` and `'inline'`. Both packages are optional peer dependencies. Development without `@druxt/devtools` prints one line saying so.
