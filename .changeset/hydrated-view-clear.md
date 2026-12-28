---
'druxt-views': patch
---

fix(#1226): a server-rendered view asks Drupal again after `druxt/clearCache` when the store has different results from the ones on the page.

The old rows were still on the page after a clear, such as on a sign-out.
