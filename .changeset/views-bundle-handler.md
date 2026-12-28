---
'@druxt/views': patch
---

fix(#982): a fields row renders the bundle of its content, such as a node's content type.

A view has that field as `type`, and Drupal's JSON:API has it as `node_type`, a reference to the content type. With `@druxt/entity`, the row now renders the label of the content type. The field was empty before.
