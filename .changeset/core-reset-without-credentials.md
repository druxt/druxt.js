---
'@druxt/core': patch
---

fix(#980): `DruxtAuthLogin` shows the **Reset password** button on each site with `auth.passwordReset`. A site without a username and password sign-in gets it in a form of its own.

That form has the username field and the button, and stands beside the button for Drupal's sign-in page.
