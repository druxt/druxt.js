---
'@druxt/core': minor
---

feat(#980): when Drupal refuses a production build's read of the site's languages, such as with the wrong build credentials, the build stops with `DRUXT_E01008`.

The site would otherwise route and proxy only its default language. A build that can't connect to Drupal warns once and builds with none. Any failure in development does the same.
