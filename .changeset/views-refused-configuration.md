---
'@druxt/views': patch
---

fix(#982): a view renders its rows when Drupal refuses its configuration, as on 1.x.

Drupal answers a view read by its `uuid` with a 403 when the reader may not see it, and the view then rendered an error in place of its rows. Its rows now render in the default view mode, with no exposed controls. A signed-in visitor's read is made again as the anonymous visitor first.

A view whose `view-id` changes no longer keeps the row view mode and the exposed controls of the view before it when the new view's configuration cannot be read.
