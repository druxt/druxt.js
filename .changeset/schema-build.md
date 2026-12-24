---
'@druxt/schema': minor
---

feat(#982): schemas are built from Drupal's display configuration during `nuxt build`, one lazy chunk each.

A build can sign in to Drupal through `druxt.build.auth`, so displays restricted to a role still get schemas. When Drupal omits displays from the build, the error keeps Drupal's list of required permissions. It identifies the missing credentials or the missing `DRUXT_BUILD_SCOPE`, because a token has no roles without a scope. A configuration type the JSON:API index does not list counts as unavailable.
