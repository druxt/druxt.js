---
'@druxt/client': minor
---

feat(#979): `prefixes` maps each langcode to the URL prefix Drupal serves it under, `{ en: '', es: 'spanish' }`, so a method's `prefix` argument takes a langcode as well as a prefix.

A langcode the map lacks is used as the prefix itself, as before. `urlPrefix()` gives the mapping. A prefix with a character a URL reserves, such as `#`, is sent as one path segment.

Drupal's Dynamic Page Cache can answer one language's JSON:API index with the links of another's. With the map, the client puts each link back under the prefix the index was asked at, as druxt 0.26.0 does.
