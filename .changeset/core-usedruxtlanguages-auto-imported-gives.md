---
'@druxt/core': minor
---

feat(#980): `useDruxtLanguages()`, auto-imported, gives the site's languages and their URL prefixes, as the build read them, with the `druxt.prefixes` option over them.

It also gives the default language, which is the language of a request without a langcode. That is `druxt.defaultLangcode` when it is set, or else the language served with no prefix, or the one Drupal answers in when every language has a prefix. With `defaultLangcode` set to a language under a prefix, an unprefixed page is still in the language served there.

When the build couldn't read the languages, the list has those `druxt.prefixes` names. With none there, or on a Drupal without a language module, it is empty.
