---
'@druxt/entity': major
---

feat(#982)!: a `DruxtEntityForm` instance has no `onSubmit()`, `onReset()` or `storedEntity`.

In a component inside the form, such as its wrapper, `useDruxtEntityForm()` gives `submit()` and `reset()`. The store's copy of the entity is `useDruxtStore().peekResource({ type, id })`, with `prefix` for a language.
