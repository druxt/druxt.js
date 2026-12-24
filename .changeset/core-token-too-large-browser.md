---
'@druxt/core': minor
---

feat(#980): where the site's server holds the session, a token whose cookie would be larger than a browser keeps doesn't set one. The limit is 4096 bytes for the name, the value and the attributes together.

The sign-in is refused with a 502 and `DRUXT_E01007`, and a refresh that answers one ends the session. On Simple OAuth 6 the scope list is the role list, so a browser sign-in with no `druxt.auth.scope` warns at build with `DRUXT_E01004`. In development, the Druxt DevTools tab notes a read in the browser that Drupal refuses to the signed-in visitor but allows an anonymous one.
