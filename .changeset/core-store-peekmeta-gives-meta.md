---
'@druxt/core': minor
---

feat(#980): the store's `peekMeta()` gives the `meta` of the document a resource came in, such as what Drupal omitted, with no request.

A stored resource's includes skip the resources Drupal already denied, and omitted links are read against the client's JSON:API path. `clearCache()` forgets the denials, and storing a resource forgets its own. An include Drupal grants later is then read again.
