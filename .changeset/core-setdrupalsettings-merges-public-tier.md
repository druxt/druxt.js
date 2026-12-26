---
'@druxt/core': minor
---

feat(#980): `setDrupalSettings()` merges the public tier over the stored one.

A runtime fetcher then keeps what the server stored at start. To replace the stored tier instead, pass `{ replace: true }` as the third argument:

```js
setDrupalSettings('default', { public: publicSettings }, { replace: true })
```
