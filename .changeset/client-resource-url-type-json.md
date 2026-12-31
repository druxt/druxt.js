---
'@druxt/client': major
---

feat(#979)!: `getCollection()` and `getCollectionAll()` read a type the JSON:API index does not list from its conventional URL, under the language prefix.

On 1.x `getCollection()` returned `false` for such a type, and `getCollectionAll()` returned `[false]`.
