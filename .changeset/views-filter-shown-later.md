---
'@druxt/views': patch
---

fix(#982): `DruxtViewFilters` fills the input of a filter it shows after it has mounted, as when the view's display changes.

The input had no text, and the next submit removed the value the page had set for that filter.
