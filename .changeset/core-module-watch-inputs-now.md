---
'@druxt/core': major
---

feat(#980)!: a module's `watch()` inputs now form its data's identity, so list every input its data depends on, or give the contract a `key()`.

The language is appended to a contract `key()`. The module's name is not, so start the key with it.
