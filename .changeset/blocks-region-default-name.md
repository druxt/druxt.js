---
'@druxt/blocks': patch
---

fix(#982): a block whose machine name is `default` renders in its region.

The region called itself until the stack was full, and the page failed. The `default` slot still renders every block of the region.
