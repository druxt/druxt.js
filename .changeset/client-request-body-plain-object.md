---
'@druxt/client': minor
---

feat(#979): a request body that is a plain object or an array is sent as JSON:API JSON.

A `Blob`, a buffer, a typed array, `FormData` or a stream is sent as it is, as 1.x's Axios sent it, for a file upload.
