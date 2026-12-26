---
'@druxt/core': minor
---

feat(#980): `cache.content` keeps every server response in the process cache, not only the index: entities, collections, views and route lookups.

It keeps them for as long as Drupal's `Cache-Control` allows. Each area is bounded by `cache.maxSize` bytes across its consumers, 50 MB by default, the least recently used going first.
