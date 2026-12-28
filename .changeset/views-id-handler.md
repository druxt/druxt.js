---
'@druxt/views': patch
---

fix(#982): a fields row renders the ID handler of a node, a term, a user, a media item or a file.

A view has such a handler as `nid`, and Drupal's JSON:API has the value as `drupal_internal__nid`. The row rendered nothing for it, with `@druxt/entity` or without.
