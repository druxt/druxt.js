---
'@druxt/router': patch
'@druxt/schema': patch
---

fix(#982): a failed route lookup or schema regeneration logs the status, its standard phrase and the URL. A less common status, such as 505, is logged without a phrase.

A production server logs a failed lookup, for a 5xx or no answer. Any server logs a regeneration that fails. With no answer, the line has the error's message in their place.

The line reads the same for every Drupal: `503: Service Unavailable (https://drupal.example/jsonapi)`.
