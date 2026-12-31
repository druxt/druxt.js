---
'@druxt/schema': minor
---

feat(#982): the build stops before bundling when it can't generate schemas, such as when Drupal omits the displays.

The error has Drupal's permissions and the credentials hint in it. The schema template emits an empty module first, so no later template or import error hides it.
