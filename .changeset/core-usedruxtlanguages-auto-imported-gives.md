---
'@druxt/core': minor
---

feat(#980): `useDruxtLanguages()`, auto-imported, gives the site's languages and their URL prefixes, as the build read them. The `druxt.prefixes` option goes over them. Set a prefix there that the build couldn't read, as the list has the langcode in its place.

It also gives the default language: `druxt.defaultLangcode` when it is set, or else the language served with no prefix, or the one Drupal answers in when every language has a prefix. Otherwise, it is `undefined`. With `defaultLangcode` set to a language under a prefix, an unprefixed page is still in the language served there.

When Drupal doesn't answer the build, or has no language module, the list has those `druxt.prefixes` names, or none. A production build stops with `DRUXT_E01008` when Drupal refuses the read.
