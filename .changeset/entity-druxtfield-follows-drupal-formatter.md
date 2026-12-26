---
'@druxt/entity': minor
---

feat(#982): `DruxtField` follows Drupal's formatter settings.

A link that opens a new window gets `rel="noopener"`, and a language without a label in the store is named by `Intl` in the URL's language, or in itself with `native_language`. `resolveFormatterSettings()` gives a field's settings.

A link field's external URL and a file's link open in the same tab unless the formatter sets a target, where 1.x always opened a new tab.
