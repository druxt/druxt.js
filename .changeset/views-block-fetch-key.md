---
'druxt-views': patch
---

fix(#1210): a views block keeps its content on a full static site when a visitor leaves a page and comes back.

The block could take the data of another views block on the page. It then disappeared, with a "Cannot convert undefined or null to object" error.
