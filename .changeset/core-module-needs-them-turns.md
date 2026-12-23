---
'@druxt/core': minor
---

feat(#980): a module that needs them turns them on in production with `requireDruxtAnchors()` from `@druxt/core/kit`, unless the site sets `false`.

The site's `false` takes precedence, with a build warning that identifies the module and its reason. The state settles once every module is in, reaches the `druxt:anchors` build hook and `useDruxtAnchors()` in the app, and the Settings section of the development tools shows it. `DruxtWrapper` puts a module's anchors on its element with its classes.
