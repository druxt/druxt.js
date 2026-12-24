---
'@druxt/entity': minor
---

feat(#982): a text field's processed HTML resolves each `src` and `href` under Drupal's files path, as an image field does.

An editor's inline image then loads with `proxy.files` off and on a static build.
