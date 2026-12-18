---
'druxt': patch
---

fix(#1142): server renders and `nuxt generate` work for a path or language prefix with characters outside ASCII, such as `/café` or `français`.

Druxt percent-encodes such a request to Drupal. A URL that is already percent-encoded is sent as written.
