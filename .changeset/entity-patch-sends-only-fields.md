---
'@druxt/entity': minor
---

feat(#982): a PATCH sends only the fields the user changed, an emptied one as `null`, or as an empty list from a multi-value select or reference.

A new entity's relationship cleared to `null` is left out of its POST, so Drupal applies the field's default. A save that a destination staged elsewhere reads `Staged`, not `Saved`. The form sets `novalidate` and checks required fields itself, each control has a `name` and a required one `aria-required`, and the status reads `Not saved` after a failure.
