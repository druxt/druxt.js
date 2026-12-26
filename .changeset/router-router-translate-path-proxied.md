---
'@druxt/router': minor
---

feat(#982): with `proxy.api` on, the browser reaches `/router/translate-path` through core's proxy, which follows a runtime `NUXT_PUBLIC_DRUXT_BASE_URL`. The server asks Drupal directly.

The language routes use the URL prefixes Drupal is configured with, such as `/english` for `en`, and a default language with no prefix has no prefixed route. The lookup under a prefix outside ASCII, such as `français`, is proxied as written and as a browser sends it.
