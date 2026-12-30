---
'@druxt/core': minor
---

feat(#980): `useDruxtAuth().fetchUser()` resolves `undefined` when no one is signed in, and its `user` state holds `null`. A read that fails while the session goes on leaves `user` as it was. `user` is `null` too once the tab sees that the session ended. After a sign-out in another tab, that is by its next Druxt client request when the server keeps the session. With the tokens in the browser, it is at the browser's cookie change event.

The `druxt-auth` route middleware never lets a signed-out visitor through. It sends them to the login page, or to `/login` when `druxt.auth.login` is `false`, as 0.x did. A sign-in returns to the `redirect` it was given only when that is a path on the site, and to the front page otherwise.
