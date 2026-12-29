---
'@druxt/schema': patch
---

fix(#982): a schema that `refresh()` loaded stays on the page when an earlier load fails after it.

This happened when the cache was cleared while the first load ran. The late failure emptied the schema and set an error.

`useDruxtSchema()` also returns `error`, which is what the last load failed with. It is `undefined` once a load succeeds.
