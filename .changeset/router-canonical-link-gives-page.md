---
'@druxt/router': major
---

feat(#982)!: the canonical link gives the page's URL on this site, from `druxt.siteUrl` or the request's origin, not Drupal's URL as 1.x did.

The request's origin follows `X-Forwarded-Host` and `X-Forwarded-Proto` only with `druxt.proxy.trustForwarded`. That stops a client's own headers from setting the canonical host. `druxt.router.canonical: false` turns it off.
