---
'@druxt/core': patch
---

fix(#980): the proxy closes the browser's connection when Drupal's response stops part way.

The browser then reports the download as failed. It was left waiting before.
