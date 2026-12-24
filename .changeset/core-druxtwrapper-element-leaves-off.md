---
'@druxt/core': minor
---

feat(#980): `DruxtWrapper`'s element leaves off an empty `class`, `id` or `style`, and any other attribute that the module itself gives as empty.

A server render then does not write `style=""`. Another attribute that the site sets stays, even when it is empty, such as `hidden`.
