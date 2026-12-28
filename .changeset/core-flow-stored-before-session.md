---
'@druxt/core': patch
---

fix(#980): with `auth.credentials`, a browser that can't store the sign-in, such as one with its session storage full, doesn't open a Drupal session.

`useDruxtAuth().loginWithCredentials()` rejects before it sends the username and password.

When two sign-ins overlap, as from two forms on one page, the browser keeps the one whose address the visitor goes to. The callback then finishes that one. One that Drupal refuses leaves the other's in place.
