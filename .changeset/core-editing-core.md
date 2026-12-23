---
'@druxt/core': minor
---

feat(#980): editing is core.

`@druxt/core/edit`, which doesn't import a framework, holds the draft model, one draft per entity and language. A draft contains the pristine resource and the edits as a field-level patch, with the changed fields, the errors keyed by their pointer, the status and the write in flight. Pure functions build the JSON:API write from it and apply a saved resource back. `useDruxtEditStore()`, auto-imported, is a Pinia store over it, shared by every editor on the page.
