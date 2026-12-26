---
'@druxt/core': minor
---

feat(#980): for a signed-in visitor, `DruxtAuthLogin` shows a sign-out button in place of the form, and signs no one in until they sign out. It shows the visitor's name when Drupal has given it.

A `DruxtAuthLoginSignedIn` wrapper replaces that state. A Drupal sign-in that could not start shows a message and emits `error`, as a failed password does. The login page and the callback page send a visitor who is already signed in on to where they were going, with no new sign-in.
