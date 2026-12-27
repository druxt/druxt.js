---
'@druxt/core': patch
---

fix(#980): a module's error keeps the `status`, `title`, `detail` and `source` of each of Drupal's errors.

These are the members `DruxtDebug` shows and the page's payload has. The error's message, and that of a failed `getResource()` in the Druxt store, has the status's standard phrase, such as `403: Forbidden`, whatever status text Drupal sent.
