---
'@druxt/entity': minor
---

feat(#982): the form saves to its `type`'s endpoint and never saves a model of another type, which development reports as `DRUXT_E04001`.

Without a form display it renders no buttons and saves nothing. `useDruxtEntityForm()` gives a wrapper the save, the reset and the state, and `DruxtEntityFormButtons` names its wrappers from the schema as 1.x did.
