---
'@druxt/menu': patch
---

fix(#982): a menu that Drupal refused with a 403 or a 404 is asked for again at the next read with the same client. Such a menu rendered empty for as long as a site kept the client.
