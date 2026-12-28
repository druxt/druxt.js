---
'@druxt/core': patch
---

fix(#980): a refresh that Drupal answers late leaves a newer sign-in's session alone.

When the site's server holds the session, a sign-in in another tab can finish while a refresh still waits on Drupal. So can a sign-out. The late answer then cleared the newer session's cookies, or replaced them with the old session's. The token route now leaves the cookies as they are, and answers 409 with the error `session_ended`.
