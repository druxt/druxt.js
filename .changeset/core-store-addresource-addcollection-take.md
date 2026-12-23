---
'@druxt/core': minor
---

feat(#980): the store's `addResource()` and `addCollection()` take `partial`, so a module seeding a view's rows records the fields each holds, and a later read of another field fetches it.

A resource with no self link is still stored. An included resource, at any depth, is stored with every field, so a sparse read of it comes from the store. Drupal's `links` on resources, relationships or collections are not kept in the store, so a page's payload doesn't name backend URLs. What Drupal omitted is kept as its reason and the omitted types and ids.
