---
'@druxt/router': minor
---

feat(#982): `/router/translate-path` is proxied through core's proxy, which follows a runtime `NUXT_PUBLIC_DRUXT_BASE_URL`.

The language routes use the URL prefixes Drupal is configured with, such as `/english` for `en`, and a default language with no prefix has no prefixed route.
