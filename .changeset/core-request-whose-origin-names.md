---
'@druxt/core': minor
---

feat(#980): a request whose `Origin` names another host answers 403, so another site's form can neither sign a visitor in nor out, and with no `Origin` the `Sec-Fetch-Site` header decides.

The site's host is the request's `Host`, or `druxt.siteUrl`'s when set, so behind a front proxy that sends another `Host`, set `siteUrl`, or `proxy.trustForwarded` for its `X-Forwarded-Host`.
