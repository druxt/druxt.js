---
'@druxt/client': minor
---

feat(#979): `prefixes` maps each langcode to the URL prefix Drupal serves it under, `{ en: '', es: 'spanish' }`, so a method's `prefix` argument takes a langcode as well as a prefix.

A langcode the map lacks is used as the prefix itself, as before. `urlPrefix()` gives the mapping.
