---
'druxt-blocks': patch
---

fix(#1182): a block listed for a system path such as `/node/1` now matches that entity's aliased page.

Before, the block showed or hid as if the path was not listed on a page with an alias, unlike in Drupal.
