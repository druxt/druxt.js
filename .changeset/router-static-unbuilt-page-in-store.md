---
'@druxt/router': patch
---

fix(#982): on a static build, a page the build didn't generate answers 404 also when Drupal's answer for its path is in the store.

A `<DruxtRouter>` with a `path`, or a call to the store, can look such a path up. A link to it then rendered the page, where a reload answered 404. The prerender manifest now decides for both. With `druxt.static.hybrid`, Drupal's answer still renders.
