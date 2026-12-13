---
'druxt-router': patch
---

fix(#1105): a redirect saved in Drupal, such as one from the Redirect module, is now sent with the status it was saved with. A page moved with a 301 used to answer 302, and search engines kept the old URL.

The router's own redirects, from an alias spelling to its canonical path and from the front page's path to `/`, still send a 302. The status shows on a server target only: with `target: 'static'`, a generated redirect is a client-side page that answers 200.
