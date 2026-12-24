---
'@druxt/core': minor
---

feat(#980): `useDruxtLanguages()`, auto-imported, gives the site's languages and their URL prefixes, as the build read them.

It also gives the default language, the one served with no prefix, which is the language of every unprefixed page. It gives none when every language has a prefix. When Drupal has no language module, or the build couldn't read the languages, the list is empty and there is no default.
