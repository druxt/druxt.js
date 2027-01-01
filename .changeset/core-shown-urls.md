---
'@druxt/core': patch
---

fix(#980): the build and the server leave the user name and password out of URLs in log messages.

That covers the warnings about the site's languages, the decoupled settings and files that were not copied. It also covers the errors of the proxy, the token route and the sign-in when Drupal can't be reached.
