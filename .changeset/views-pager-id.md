---
'druxt-views': patch
---

fix(#1049): a view pages when its pager ID in Drupal isn't 0.

The view and its pager read and write the page at the pager's place in `page`, such as `page=0,2` for page 2 of pager 1.
