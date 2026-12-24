---
'@druxt/schema': major
---

feat(#982)!: the module reads `druxt.schema` through `useDruxtSettings()` in the app and `useDruxtServerSettings()` in its server route.

The module's defaults, `refresh` and `filter`, resolve below the settings Drupal publishes, so Drupal can change them. Only the site's own options go into the public runtime config.

BREAKING CHANGE: `$druxt.settings` is gone. Read the settings with `useDruxtSettings()`.
