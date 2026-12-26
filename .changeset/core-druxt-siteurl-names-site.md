---
'@druxt/core': minor
---

feat(#980): `druxt.siteUrl` names the site's public origin for links a page emits about itself.

It defaults to an empty string, so `NUXT_PUBLIC_DRUXT_SITE_URL` can set it on a site that does not declare it in `nuxt.config.ts`.
