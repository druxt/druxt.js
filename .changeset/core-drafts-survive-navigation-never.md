---
'@druxt/core': minor
---

feat(#980): drafts survive navigation and never reach the payload.

`clearCache()` keeps them, and `clearCache({ drafts: true })`, which a sign-in and a sign-out run, closes them. A save goes to a destination, Drupal's JSON:API by default, through the client the editor gives, or one that a module defines with `defineDruxtEditDestination()` and adds with `useDruxtEditStore().addDestination()`. The saved resource goes into the core store, so every module reading the entity renders it. A save to a destination that was not added by a module doesn't run, and development logs `DRUXT_E01003`.

A new entity's draft becomes the saved entity's. One opened with no language takes the language Drupal answered. An editor that opens the entity in the draft's language later finds the edits in it.
