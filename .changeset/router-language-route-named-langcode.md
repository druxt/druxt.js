---
'@druxt/router': major
---

feat(#982)!: each language Drupal serves under a URL prefix has one route, named `druxt-router__<langcode>`, which takes the language's front page and every path below it.

1.x added a second route for the front page, `druxt-router__<langcode>__home`. The routes are added in Nuxt's `pages:extend` hook, where 1.x added them in `modules:done`. A site that reads the home route by name, or changes Druxt's routes in a hook of its own, uses the one route. A module listed after the Druxt modules now receives these routes in its own `pages:extend` handler, so list an i18n module before them.
