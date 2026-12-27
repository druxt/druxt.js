---
'@druxt/router': patch
'@druxt/schema': patch
---

fix(#982): a failed route lookup or schema regeneration logs the status, its standard phrase and the URL.

The line reads the same for every Drupal: `503: Service Unavailable (https://drupal.example/jsonapi)`.
