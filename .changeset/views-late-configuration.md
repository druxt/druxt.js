---
'@druxt/views': patch
---

fix(#982): a view whose `view-id` changes keeps the new view's configuration when the old one's arrives late.

The rows of the new view rendered with the old view's row plugin, controls and `view` prop.
