---
'@druxt/schema': minor
---

feat(#982): each field of a view or form schema has `settings.translatable`.

It comes from the field's config, else its base field override, else `true`.
