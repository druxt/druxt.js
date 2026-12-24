---
'@druxt/core': minor
---

feat(#980): the build prerenders Drupal's published pages, every published node and taxonomy term the build may read, under its language's prefix, unless `druxt.static.routes` is false. A list in `druxt.static.routes` limits the types Druxt reads from Drupal. Nitro still prerenders the routes a site configures and the links its crawler finds.

It fails, naming each type and language, when it can't list one. A page that the build's credentials may not read is left out, with no error. This is new: a 0.x static build generated only the pages Nuxt's crawler reached by following links. With `druxt.static.routes: false`, a build does the same.
