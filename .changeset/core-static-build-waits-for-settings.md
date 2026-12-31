---
'@druxt/core': minor
---

feat(#980): the pages of a static build wait for Drupal's decoupled settings, so each file has the site name, logo, theme and regions that Drupal publishes.

The pages rendered first kept the values of `nuxt.config.ts` before. The build waits with its credentials or as an anonymous visitor, for 30 seconds at most. After that, or when the read fails, it goes on with what `druxt.site` sets, and warns once. A running server takes requests during its first read, as before.
