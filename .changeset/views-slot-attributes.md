---
'@druxt/views': patch
---

fix(#982): the attributes on a view wrapper's slot go to what the slot renders, as on 1.x.

`<slot name="results" class="card" />` puts the class on each row. For a display that shows fields, each field's `DruxtField` gets it, and a field that renders as plain text without `DruxtField` has no element to take it. The `filters`, `sorts` and `pager` slots put theirs on the control. The attributes were dropped.
