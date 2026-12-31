---
'@druxt/router': minor
---

feat(#982): the router module reads the site's language prefixes at build, so an entity front page on a site that serves English unprefixed goes to `/`, not to `/en`.

`homePathFor(route, prefixes)`, imported from `@druxt/router/runtime`, and the router's `homePath(route)` give that path. When Drupal refuses a production build's read of the languages, the build stops with core's `DRUXT_E01008`. A build that can't connect to Drupal, and any failure in development, warns once and builds the routes of the languages `druxt.prefixes` sets, or none.
