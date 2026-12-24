---
'@druxt/core': minor
---

feat(#980): the proxy streams each request's body.

The browser receives Drupal's redirects, with a location on Drupal's base URL moved to the site, and Drupal's cookies are set for the site's host. The forwarding headers come from the site's own view of the request. Any the browser sent are dropped, unless `proxy.trustForwarded` says a front proxy set them.
