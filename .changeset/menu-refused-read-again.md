---
'@druxt/menu': patch
---

fix(#982): a menu that Drupal refused with a 403 or a 404 is asked for again at the next read, by `readMenu()` or by the menu store's `get()`. Such a menu rendered empty for as long as a site kept the client. A menu the server rendered empty is asked for again after a flush.

A `DruxtMenu` whose source failed to answer is read again when the menus are flushed, as by `clearCache()`. Before, only a change of its name or language made it read again.
