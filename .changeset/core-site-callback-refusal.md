---
'@druxt/core': patch
---

fix(#980): a sign-in that Drupal refuses at its authorize step ends on a callback page of the site's own, as it does on the page Druxt adds.

Drupal sends the visitor back with an `error` and the sign-in's `state`. The core plugin then asks Drupal to end the session `auth.credentials` opened, and logs a warning with the reason for the developer.
