---
'@druxt/core': major
---

feat(#980)!: the proxy sends Drupal only its own session cookie, `SESS` or `SSESS` and a hash, or the name `cache.sessionCookie` matches.

druxt-auth 0.x's proxy sent all of the browser's cookies. A site's other cookies now stay on the site, nuxt-auth-utils' `nuxt-session` among them, unless `cache.sessionCookie` matches their name. Druxt's `druxt.auth.*` cookies always stay.
