---
'@druxt/client': patch
---

fix(#979): the client leaves the user name and password out of URLs in log messages and in the message of an error it throws.

They can come from a `baseUrl` such as `https://name:password@drupal.example`. The URL it requests is the one it was given. `shownUrl()`, `shownMessage()` and `shownError()` do the same for a site's own messages.
