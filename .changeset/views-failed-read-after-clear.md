---
'@druxt/views': patch
---

fix(#982): a view drops its rows when the read after `clearCache()` fails, as on 1.x.

A site that changes the visitor without a reload calls `clearCache()`, and the rows on the page were the last visitor's. They stayed when Drupal could not be reached or answered with an error. Another failed read, such as one after a flush of one view or for another page, still keeps the rows, unless Drupal answered 401 or 403.

They go too when a change of `view-id`, `display-id`, language or arguments cannot be read.

An answer with no data, such as a maintenance page's, now gives a view with no rows, as on 1.x. The view kept the rows it had.
