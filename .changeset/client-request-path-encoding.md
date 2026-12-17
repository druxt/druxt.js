---
'druxt': patch
---

fix(#1142): a request from a server render percent-encodes characters outside ASCII, as a browser does.

Node sent such a character as it was written, which isn't a valid URL, so Drupal refused the request or read another path. That broke server renders and `nuxt generate` for a language served under a prefix such as `français`, and for a path such as `/café`. A URL that is already percent-encoded is sent as written.
