---
'@druxt/entity': minor
---

feat(#982): a `basic_string` field, the formatter of a long plain text field, renders as a string.

The `druxt-field__item--multiple` class reflects the field's cardinality, so a field that allows several values marks its items even when it holds one.

A plain string, a number or a raw `value` renders as text, where 1.x wrote it as HTML.
