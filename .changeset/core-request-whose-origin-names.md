---
'@druxt/core': minor
---

feat(#980): where the site's server holds the session, a sign-in or sign-out request whose `Origin` names another host answers 403. Another site's form can then neither sign a visitor in nor out. With no `Origin`, the `Sec-Fetch-Site` header decides.

The site's host is the request's `Host`. `druxt.siteUrl`'s host is accepted as well when it is set. Behind a front proxy that sends another `Host`, set `siteUrl`, or `proxy.trustForwarded` for its `X-Forwarded-Host`.
