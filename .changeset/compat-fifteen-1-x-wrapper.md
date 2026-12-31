---
'@druxt/compat': minor
---

feat(#984): the sixteen 1.x wrapper mixins are available, each over the 2.x props object that replaced it.

- `value`, `model` and `input` are kept, and the 2.x model passes through them.
- The view mixin's `model` has the page, the filters and the sort that the view's parent binds.
- `$fetchState` is on the schema and router entity mixins, which loaded in `fetch()` in 1.x. `$fetch()` loads a schema again.
- `getResource()` and `getEntity()` pass on a `query` and `bypassCache`.

A view wrapper's `view` is the view's configuration, read as `view.label`. 1.x passed Drupal's document, read as `view.data.attributes.label`.
