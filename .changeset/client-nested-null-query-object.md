---
'@druxt/client': minor
---

feat(#979): a nested null in a query object is left out of the query string, as an `IS NULL` condition must have no value.
