---
'@druxt/router': patch
---

fix(#982): the build warns of a catch-all page that is nested in another page, such as `pages/writing/[...slug].vue` beside `pages/writing.vue`.

Only a catch-all page at the top level was named. The paths under a nested one lost Drupal's routes and redirects, and the build did not say so.
