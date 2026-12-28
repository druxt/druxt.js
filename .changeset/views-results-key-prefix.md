---
'@druxt/views': patch
---

fix(#982): `resultsKey()` keeps the results of a site with no language prefix apart from those of a language served at `/_none`.

The key's prefix is now percent-encoded, and empty for no prefix, where it was `_none`. A site that reads `useDruxtViewsStore().results` by a key it wrote itself can build the key with `resultsKey()`.
