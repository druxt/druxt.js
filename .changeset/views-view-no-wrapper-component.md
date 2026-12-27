---
'@druxt/views': minor
---

feat(#982): a view with no wrapper component of its own renders its rows as its display configures them.

An entity row is a `DruxtEntity` in the display's row view mode, and a fields row is one `DruxtField` per listed field, in the display's order. Each row is handed the URL's language.
