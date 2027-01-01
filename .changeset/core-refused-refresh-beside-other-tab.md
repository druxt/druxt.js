---
'@druxt/client': patch
'@druxt/core': patch
---

fix(#980): tabs that refresh one sign-in together stay signed in, and keep the Drupal session beside it.

Drupal takes a refresh token once, and refuses the other tabs. With the tokens in the browser, a refusal that came first ended the Drupal session of `auth.passwordSession` or `auth.credentials`, and could sign every tab out of the site.

The token route now asks Drupal once, and gives each tab with that refresh token the new tokens. An older refresh token is still refused, and the Drupal session stays when another tab's refresh succeeds.

When Drupal refuses the newest refresh token, the Drupal session ends. A tab that repeats the token before it then gets no tokens.

A refresh in `@druxt/client` now resolves when another tab stored the same new tokens first.
