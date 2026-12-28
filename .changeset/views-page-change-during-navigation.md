---
'@druxt/views': patch
---

fix(#982): two quick changes on a view's own route both reach the URL, as on 1.x.

A navigation can wait on an async route middleware. A sort chosen in that time now starts from the filter that waits, and not from the filter still in the URL. The controls show the new values at once.
