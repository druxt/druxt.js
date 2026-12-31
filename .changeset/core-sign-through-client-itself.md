---
'@druxt/core': minor
---

feat(#980): a sign-in through the client itself, `$druxt.auth.loginWithPassword()`, ends the session the browser had as it asks Drupal, as 0.x did.

A sign-in Drupal refuses then leaves the browser signed out, never signed in as the user before. Server renders for one browser that need a refresh at once share one refresh within the server process, as Simple OAuth accepts a refresh token once. Tabs opening together after Drupal revoked the visitor's access token are one such case.
