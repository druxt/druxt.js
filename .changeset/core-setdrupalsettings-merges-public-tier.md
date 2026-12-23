---
'@druxt/core': minor
---

feat(#980): `setDrupalSettings()` merges the public tier over the stored one.

A runtime fetcher then keeps what the server stored at start, and `{ replace: true }` replaces it instead.
