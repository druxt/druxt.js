---
'@druxt/views': patch
---

fix(#982): a view keeps the newest results when two reads of them overlap.

A read past the store, with `query.bypassCache` or `getResults({ bypassCache: true })`, could end before an ordinary read that started earlier. The earlier read's older rows then replaced the newer ones on the page. An earlier read that ends last now answers with the newer results, also when a flush came between the two.
