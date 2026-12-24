---
'@druxt/core': minor
---

feat(#980): `useDruxtAuth().fetchUser()` resolves `undefined` when no one is signed in, and its `user` state holds `null`. `user` is `null` once the session has ended too, whatever ended it.

The `druxt-auth` route middleware never lets a signed-out visitor through. It sends them to the login page, or to `/login` when `druxt.auth.login` is `false`, as 0.x did. A sign-in returns to the `redirect` it was given only when that is a path on the site, and to the front page otherwise.
