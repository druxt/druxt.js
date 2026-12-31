---
'@druxt/core': patch
---

fix(#980): a module's error keeps the `status`, `title`, `detail` and `source` of each of Drupal's errors.

These are the members `DruxtDebug` shows and the page's payload has. The error's message has the status and its standard phrase, such as `403: Forbidden`, whatever status text Drupal sent. A failed `getResource()` in the Druxt store has the phrase alone in `error.message`, and the status in `error.statusCode`.
