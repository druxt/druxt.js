---
'@druxt/core': patch
---

fix(#980): a refresh that the site reads after its sign-in ended leaves a newer sign-in's cookies alone.

A tab can send a refresh while another tab signs in again. The token route then cleared the newer session's cookies when Drupal refused the older refresh token. With the session in the site's own cookies, it replaced them when Drupal accepted it. The route now remembers an ended session for ten seconds, and a refresh of it leaves the browser's cookies as they are.

With the tokens in the browser, the route also answers 400 to a refresh token that is not a string, and doesn't ask Drupal.
