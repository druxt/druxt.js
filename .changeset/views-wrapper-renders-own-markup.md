---
'@druxt/views': major
---

feat(#982)!: a wrapper that renders its own markup replaces the rows by not rendering the slot.

A template passed to the module replaces them as it does for every module. `displayOption`, `registeredComponent`, `renderRows`, `viewRow`, `viewFieldRows` and `DruxtViewRowsContext` are exported from `@druxt/views/runtime`. `druxt.views.query.bypassCache`, or a wrapper's, reads the results past the store's copy, as entity's does.
