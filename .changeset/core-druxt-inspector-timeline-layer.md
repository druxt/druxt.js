---
'@druxt/core': minor
---

feat(#980): a Druxt inspector and a timeline layer are added to Vue DevTools.

The console prints the defaults in use, with any quiet errors in a group of their own. The page itself has nothing added to it. An unknown `develMessages` value, such as 1.x's `'indicator'`, warns once at build, naming `'devtools'` and `'inline'`. The tools come from `@druxt/devtools`, an optional peer dependency a site adds as a dev dependency, and development without it prints one line saying so.
