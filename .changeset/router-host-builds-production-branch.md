---
'@druxt/router': minor
---

feat(#982): a host that builds the production branch under another origin, such as a branch-deploy URL, would publish that origin as the canonical: set `druxt.siteUrl` or `NUXT_PUBLIC_DRUXT_SITE_URL` in production.

Without it, a server logs one warning.
