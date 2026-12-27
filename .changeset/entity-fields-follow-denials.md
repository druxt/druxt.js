---
'@druxt/entity': patch
---

fix(#982): an entity leaves out a reference once a later read finds that Drupal denies it.

The fields were built once for an entity whose values stayed the same, such as one a parent gives through `v-model`. A change to what Drupal denies, on its own, did not reach them until something else about the entity changed.
