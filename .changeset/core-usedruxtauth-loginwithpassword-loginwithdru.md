---
'@druxt/core': minor
---

feat(#980): `useDruxtAuth().loginWithPassword()` and `loginWithDrupal()` refuse too, wherever a site calls them: while the visitor is signed in they do not send anything, and the session and `user` stay as they are.

They reject with an error whose `name` is `DRUXT_AUTH_SIGNED_IN`, a constant auto-imported with `useDruxtAuth()`. A site tells the refusal from a failed sign-in by that name. To sign in as someone else, sign out first, with `await useDruxtAuth().logout()`. It takes the path to go to next, such as the site's login page.
