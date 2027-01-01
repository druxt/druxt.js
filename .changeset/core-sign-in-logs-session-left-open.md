---
'@druxt/core': patch
---

fix(#980): the server logs when a sign-in leaves the last visitor's Drupal session open, as it does at a sign-out.

A sign-in closes the Drupal session the site opened before it. When Drupal can't be reached or doesn't close it, the browser's cookies are cleared, and Drupal keeps the session until it expires.
