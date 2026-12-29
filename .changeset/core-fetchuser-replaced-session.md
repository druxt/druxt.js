---
'@druxt/core': patch
---

fix(#980): `useDruxtAuth().fetchUser()` drops the answer for a session that another tab replaced while Drupal was asked, and resolves `undefined`.

`user` stays as it is then. It is the earlier session's until the user is read for the session the browser has now.
