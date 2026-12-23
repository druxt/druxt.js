---
'@druxt/client': minor
---

feat(#979): an `endpoint` option that is empty, `/` or undefined is read as the default, `/jsonapi`, and the endpoint is kept with one leading slash and no trailing one.

`normalEndpoint()`, `trimEndSlashes()` and `trimStartSlashes()` are exported for a package that joins paths the same way.
