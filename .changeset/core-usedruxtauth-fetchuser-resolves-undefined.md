---
'@druxt/core': minor
---

feat(#980): `useDruxtAuth().fetchUser()` resolves `undefined` when no one is signed in, and its `user` state holds `null`. A read that fails while the session goes on leaves `user` as it was. `user` is `null` too once the tab sees that the session ended, such as by a sign-out in another tab.

The `druxt-auth` route middleware sends a signed-out visitor on a guarded page to the login page, or to `/login` when `druxt.auth.login` is `false`, as 0.x did. The login and callback pages, a page with `auth: false` or `auth: 'guest'`, and an unmatched path aren't guarded. A sign-in returns to the `redirect` it was given only when that is a path on the site, and to the front page otherwise.
