---
'@druxt/views': patch
---

fix(#982): a view with `query.bypassCache` on a generated page reads its results again in the browser, as on 1.x, when `druxt.static.hybrid` is on.

The page showed the rows the build read until the next build. On a static site with no Drupal at run time, which is the default, the view still shows those rows and doesn't ask Drupal. 1.x did on every static site.
