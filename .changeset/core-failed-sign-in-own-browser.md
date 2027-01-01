---
'@druxt/core': patch
---

fix(#980): when Drupal fails to answer a sign-in, the browser's last session ends, whatever other browsers do meanwhile.

With `auth.passwordSession` or `auth.credentials`, a sign-in in another browser could leave this one signed in as its last visitor. A newer sign-in in the same browser keeps its cookies when an earlier one fails late, also after a page rendered on the server refreshed the session. This covers one Nuxt process.
