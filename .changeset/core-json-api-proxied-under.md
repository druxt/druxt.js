---
'@druxt/core': minor
---

feat(#980): the JSON:API is proxied under the language prefixes Drupal is configured with, such as `/english` for `en`, and a default language with no prefix is served unprefixed. A prefix outside ASCII, such as `français`, is proxied as written and as a browser sends it.

`getLanguages()` returns each language with its prefix, and `getLanguagePrefixes()` returns the configured prefixes. Each prefix is read from the language of Drupal's answer, so an index cached with another language's links reads the same. A Druxt module proxies a path of its own with `addDruxtProxy()` from `@druxt/core/kit`.
