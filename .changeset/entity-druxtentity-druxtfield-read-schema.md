---
'@druxt/entity': minor
---

feat(#982): `DruxtEntity` and `DruxtField` read the schema of the URL's language.

A Spanish page then renders Drupal's Spanish labels and suffixes. The langcode is turned into the URL prefix the site gives the language, such as `spanish` for `es`.
