---
'@druxt/client': major
---

feat(#979)!: `createResource()` and `updateResource()` send the POST or PATCH for a type the index does not list.

A type Drupal does not expose rejects with the request's `DruxtError`. 1.x returned `false` without sending anything.
