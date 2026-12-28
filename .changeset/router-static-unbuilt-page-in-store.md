---
'@druxt/router': patch
---

fix(#982): on a static build, a page the build didn't generate answers 404 also when Drupal's answer for its path is in the store.

A `<DruxtRouter>` with a `path`, or a call to the store, can look such a path up. A link to it then rendered the page, where a reload answered 404. The prerender manifest now decides for both. When it can't be read, the stored route still renders. So does Drupal's answer with `druxt.static.hybrid`.

A page the build generated renders from its payload when the store has Drupal's error for its path. A redirect page the build wrote is followed when the store has another answer for it, with `hybrid` too.
