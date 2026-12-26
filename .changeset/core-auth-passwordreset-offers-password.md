---
'@druxt/core': minor
---

feat(#980): `druxt.auth.passwordReset` offers the password reset of druxt-auth 0.x.

`DruxtAuthLogin` shows a **Reset password** button, and has the `reset` wrapper prop and the `reset` event again. `useDruxtAuth().resetPassword()` asks from a site's own code. Both go through `POST /api/_druxt/auth/password`, a route of the site's server that takes a request from the site's own pages only. It sends Drupal the visitor's address for flood control. Its answer is a 204 whatever Drupal answers, which hides whether an account exists.
