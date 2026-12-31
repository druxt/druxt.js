---
'@druxt/menu': patch
---

fix(#982): the menu store's `get()` reads with the client it is given. A menu it had stored for the app's own client was the answer for another client too. A read with another client doesn't use the store.
