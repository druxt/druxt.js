---
'@druxt/views': patch
---

fix(#982): each row on the page follows the newer results that another read of its view brings.

A read past the store, such as `getResults({ bypassCache: true })`, updated the view, and its rows' `DruxtEntity` kept the older fields. The rows Drupal gives a `self` link are now put in the Druxt store too, both for a view on the page and for one that hydrates after the read.
