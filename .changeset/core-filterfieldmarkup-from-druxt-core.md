---
'@druxt/core': minor
---

feat(#980): `filterFieldMarkup()`, from `@druxt/core/markup`, which doesn't import a framework, filters a field's description to the tags Drupal's `FieldFilteredMarkup` allows.

A tag keeps only its `href`, `src`, `alt`, `title` and `class`. Drupal keeps others, such as `width`.

A protocol-relative `//host` URL names another host, so it goes. A custom element, such as `<b-custom>`, is not the allowed tag its name starts with.
