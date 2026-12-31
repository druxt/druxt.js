---
'@druxt/core': minor
---

feat(#980): `druxt.prefixes` sets a language's URL prefix, as `{ es: 'spanish' }`, for a Drupal whose prefix the build cannot read. It replaces a prefix the build did read.

The routes, the proxy and the client all use it. Any other language keeps the prefix the build read. A language Drupal does not list is added.
