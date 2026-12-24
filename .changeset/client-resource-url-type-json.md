---
'@druxt/client': major
---

feat(#979)!: `getCollection()` and `getCollectionAll()` read a type the JSON:API index does not list from its conventional URL, under the language prefix.

On 1.x both returned `false` for such a type.
