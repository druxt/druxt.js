---
'@druxt/core': patch
---

fix(#980): a sign-out clears Drupal's session cookie when `auth.drupalLogout` answers with an HTML page or a redirect to the logout confirmation form.

The server also logs that Drupal kept the session. The sign-out took such an answer for an ended session before, and Drupal's own pages went on as the visitor. The default path, `/user/logout?_format=json`, isn't affected.
