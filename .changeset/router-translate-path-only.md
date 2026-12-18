---
'druxt-router': patch
---

fix(#1055): a page opened with a query string, such as `/recipes?page=2`, resolves and no longer shows a 404.

A redirect to the page's clean URL, or to the home path, keeps the query string and the hash. `/node/1?page=2` goes to `/recipes?page=2`.
