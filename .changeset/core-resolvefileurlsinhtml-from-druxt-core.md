---
'@druxt/core': minor
---

feat(#980): `resolveFileUrlsInHtml()`, from `@druxt/core/files`, resolves the file URLs inside markup, such as an editor's inline image.

It reads the quoted `src` and `href` attributes whose path starts with `/sites/<site>/files/` or `/system/files/`. A file path under Drupal's own base path isn't matched.
