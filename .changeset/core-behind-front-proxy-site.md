---
'@druxt/core': minor
---

feat(#980): behind a front proxy the site trusts, `proxy.trustForwarded`, or `NUXT_DRUXT_PROXY_TRUST_FORWARDED` at runtime, passes on that proxy's `X-Forwarded-*` headers and `X-Real-IP`, and adds the visitor to its `X-Forwarded-For` chain.

The proxy sends Drupal no header meant for one hop: `Connection`, a header it names, `TE`, `Trailer` or a `Proxy-` header. Nor does it send a `Forwarded` header. The option is private runtime config, never sent to the browser.
