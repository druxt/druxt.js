---
'@druxt/core': minor
---

feat(#980): a Druxt inspector and a timeline layer are added to Vue DevTools, on a site with `@druxt/devtools` and `@vue/devtools-api` as dev dependencies.

The console prints the defaults in use, with quiet errors in their own group, or with Nuxt DevTools one line of counts. A module with no wrapper is a default there, not reported on the page. With `develMessages: 'inline'`, the console doesn't print a summary, and the page reports a module with neither a wrapper nor a default slot. A module's error is on the page with either value, unless it is quiet.

An unknown value, such as 1.x's `'indicator'`, warns once at build, naming `'devtools'` and `'inline'`. Development without `@druxt/devtools` prints one line saying so.
