---
'@druxt/core': minor
---

feat(#980): `DruxtWrapper`'s element leaves off an attribute the module was given empty.

A server render then does not write `style=""`.
