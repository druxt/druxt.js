---
'@druxt/entity': minor
---

feat(#982): `DruxtField` follows Drupal's formatter settings.

A link whose target is `_blank` gets `rel="noopener"`, and a language without a label in the store is named by `Intl` in the URL's language, or in itself with `native_language`. `resolveFormatterSettings()` gives a field's settings.

A file's link opens in the same tab, and so does a link field's external URL unless its formatter sets a target. 1.x always opened a new tab.
