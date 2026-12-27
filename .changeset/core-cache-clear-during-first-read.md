---
'@druxt/core': patch
---

fix(#980): a Druxt cache clear that arrives while the server makes its first read of Drupal's decoupled settings reads them again.

The change it was sent for then reaches the site without another clear.
