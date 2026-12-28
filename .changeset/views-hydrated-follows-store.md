---
'@druxt/views': patch
---

fix(#982): a server-rendered view shows the newer results that another view of the same query stores, as on 1.x.

So does the second of two views on a page that share one read. Before, only a view that had read its results in the browser followed the store.
