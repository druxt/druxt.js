---
'@druxt/core': minor
---

feat(#980): `useDruxtLanguages()`, auto-imported, gives the site's languages and their URL prefixes, as the build read them.

It also gives the default language, which is the language of every unprefixed page and of a request without a langcode. That is the language served with no prefix, unless every language has one. When Drupal has no language module, or the build couldn't read the languages, the list is empty and there is no default.
