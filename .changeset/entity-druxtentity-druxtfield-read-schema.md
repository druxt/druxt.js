---
'@druxt/entity': minor
---

feat(#982): `DruxtEntity` and `DruxtField` read the schema of the page's language, or of their `langcode` prop.

A Spanish page then renders Drupal's Spanish labels and suffixes. The langcode is turned into the URL prefix the site gives the language, such as `spanish` for `es`.
