---
'@druxt/schema': minor
---

feat(#982): the build reads the displays page by page, and by entity type when Drupal answers an error past the first page.

A site with Drupal Canvas 1.12.0 answers such an error for every configuration collection. The displays are then read again by entity type, and by bundle for a type with more than a page of them. A first page that fails still stops the build. So does a bundle with more than a page of displays of its own on such a site, as the build never leaves displays out.
