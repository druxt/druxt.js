---
'@druxt/entity': minor
---

feat(#982): a relationship, by its storage's target type, includes its entity, and a formatter linking to the entity requests its path.

`display` replaces the formatter, its settings and the label. With it, a field the view display hides still renders, its storage facts read from the form display. Standalone fields are read only. `useDruxtField()` loads a field from them the same way, and reports a failed load as `error`.
