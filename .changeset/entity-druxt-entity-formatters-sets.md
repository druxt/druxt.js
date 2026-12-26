---
'@druxt/entity': minor
---

feat(#982): `druxt.entity.formatters` sets the site's default settings for any formatter.

A default fills only a setting that is missing or `null`, such as a contrib formatter's or one a standalone field's display leaves out. When a Drupal setting is empty, it is still a value, and the default does not replace it.
