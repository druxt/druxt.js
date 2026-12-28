---
'@druxt/blocks': patch
---

fix(#982): a block takes the attributes its region's slot is rendered with, and has a ref on `DruxtBlockRegion`, as in 1.x.

In a region's wrapper, `<slot name="umami_branding" class="top" />` gives the class to the block, and `<slot class="item" />` gives it to every block. The ref is named by the block's machine name.
