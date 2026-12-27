---
'@druxt/core': minor
---

feat(#980): `useDruxtSiteLink()`, which is auto-imported, finds the two kinds of link from Drupal that aren't what they look like.

A path to a Drupal file is an `href` to where the site serves Drupal's files. An absolute `http` or `https` URL on Drupal's host, or on the site's own, is a route of the site. When such a URL is to a Drupal file, or its path starts with `//`, it stays an `href`, as written. Where Druxt keeps Drupal's address out of the pages, an absolute URL on Drupal's host is a link like any other.

`DruxtField` and `DruxtMenuItem` ask it first. `resolveSiteLink()` and `isFilePath()`, from `@druxt/core/files`, are the same rule with no framework. For those two, they replace `resolveLink()`, `getLinkUrl()` and `getFrontendUrl()` of `druxt` 0.26.0.
