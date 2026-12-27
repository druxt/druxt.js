---
'@druxt/core': patch
---

fix(#980): with `auth.credentials`, a callback that has neither a code nor an error asks Drupal to end the session the sign-in opened, as other failed sign-ins do.

Drupal always answers with one or the other, so this is for a site where something between the two takes the code out. A callback the browser did not start ends nothing.
