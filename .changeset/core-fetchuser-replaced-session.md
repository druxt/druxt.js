---
'@druxt/core': patch
---

fix(#980): `useDruxtAuth().fetchUser()` drops the answer for a session that another tab replaced while Drupal was asked, and resolves `undefined`.

`user` stays the one of the session the browser has now.
