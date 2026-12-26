---
'@druxt/schema': minor
---

feat(#982): `$druxtSchema.import()` throws an error with `excluded` for a display that `druxt.schema.filter` left out.

The build records the excluded displays. Such a display never falls back to the `default` display, as a mode Drupal has no display for does. In 1.x an excluded display fell back too.
