---
'@druxt/core': minor
---

feat(#980): the JSON:API is proxied under the language prefixes Drupal is configured with, such as `/english` for `en`, and a default language with no prefix is served unprefixed.

`getLanguages()` returns each language with its prefix, and `getLanguagePrefixes()` returns the configured prefixes. A Druxt module proxies a path of its own with `addDruxtProxy()` from `@druxt/core/kit`.
