---
'@druxt/menu': patch
---

fix(#982): the attributes on a menu wrapper's slot go to each item of the top level, as on 1.x. `<slot class="card" />` puts the class on each.
