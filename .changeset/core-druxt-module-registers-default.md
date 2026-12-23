---
'@druxt/core': minor
---

feat(#980): a Druxt module registers its default settings with `addDruxtDefaults()` from `@druxt/core/kit`.

The build holds them, and neither an environment variable nor the public runtime config changes them. They resolve after core's defaults and before the settings Drupal publishes and the site's config, so Drupal can change a module's default too.
