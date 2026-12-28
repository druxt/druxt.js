---
'@druxt/views': patch
---

fix(#982): a `DruxtView` given its results by `v-model` renders them, and does not read the view's results from Drupal.

It read them anyway, rendered Drupal's rows and wrote those to the `v-model`. After a filter, sort or page change, the view reads its own results.
