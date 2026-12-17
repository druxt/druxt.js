---
'druxt-router': patch
---

fix(#1105): a redirect saved in Drupal, such as one from the Redirect module, is sent with its saved status, such as 301, and not always 302.

The router's redirects from an alias spelling to its canonical path, and from the front page's path to `/`, still send a 302. With `target: 'static'`, a generated redirect is a client-side page that answers 200.
