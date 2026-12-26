---
'@druxt/router': minor
---

feat(#982): on a static build the middleware reads the prerender manifest the build wrote.

A redirect page in it is followed with no request to Drupal. A page the build didn't generate answers 404 with no request to Drupal, unless the manifest can't be read. With `druxt.static.hybrid`, the middleware asks Drupal about it instead, and answers 404 when Drupal can't be reached, where it showed "The Drupal backend could not be reached".
