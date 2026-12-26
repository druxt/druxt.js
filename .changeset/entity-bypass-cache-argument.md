---
'@druxt/entity': major
---

feat(#982)!: a `query.bypassCache` function is called with the Nuxt app, not the Nuxt context.

On a static build an entity is not read again when the page mounts, with `bypassCache` or without.
