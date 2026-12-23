---
'@druxt/core': minor
---

feat(#980): `getResource()` waits for a request already in flight for the same resource with another query, unless the store already answers.

A second reader of one entity, such as a standalone field beside its entity, is then answered from the store. A request with the same query is shared, its failure included.
