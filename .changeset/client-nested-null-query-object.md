---
'@druxt/client': minor
---

feat(#979): a nested null in a query object is left out of the query string, as an `IS NULL` condition must have no value.

An `include` or a `sort` given as a list is joined into the one value Drupal reads, `include=uid,field_tags`. 1.x repeated the key, and Drupal read the last item alone. A nested key's brackets are percent-encoded, as a top-level key's were.
