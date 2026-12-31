---
'@druxt/entity': minor
---

feat(#982): in the `full` view mode, a router page's mode, `DruxtEntity` renders the entity's label above its fields as `<h1 class="druxt-entity__label">`.

It does not render that `h1` when the display shows the label field or the entity is nested in another entity's field. A wrapper that declares a `mode` prop receives the mode asked for, so a `default` display's wrapper can tell a router page from a listed one.
