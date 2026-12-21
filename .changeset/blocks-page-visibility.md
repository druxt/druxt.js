---
'druxt-blocks': patch
---

fix(#1162): blocks set to "Hide for the listed pages" no longer appear on those pages, including `<front>`.

Paths match regardless of case, so `/recipes/*` matches `/Recipes/soup`.
