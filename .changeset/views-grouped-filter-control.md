---
'@druxt/views': patch
---

fix(#982): the control of a grouped filter has the group's identifier, under which Drupal reads the value, and the group's label.

`exposedFilters()` gives them too. The control had the filter's own identifier, so what a visitor typed there had no effect when the two differ. It takes the number of a group.
