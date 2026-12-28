---
'@druxt/views': patch
---

fix(#982): the attributes on a view wrapper's slot go to what the slot renders, as on 1.x.

`<slot name="results" class="card" />` puts the class on each row, and the `filters`, `sorts` and `pager` slots put theirs on the control. They were dropped.
