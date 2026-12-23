---
'@druxt/core': minor
---

feat(#980): `useDruxtSiteLink()`, which is auto-imported, finds the two kinds of link from Drupal that aren't what they look like. A path to a Drupal file is an `href` to where the site serves Drupal's files. An absolute URL on Drupal's host, or on the site's own, is a route of the site.

`DruxtField` and `DruxtMenuItem` ask it first. `resolveSiteLink()` and `isFilePath()`, from `@druxt/core/files`, are the same rule with no framework. They replace the `resolveLink()`, `getLinkUrl()` and `getFrontendUrl()` helpers of `druxt` 0.26.0.
