---
'@druxt/entity': minor
---

feat(#982): a mode Drupal has no display for renders the `default` display, quietly.

A display `druxt.schema.filter` excluded, where it would render, does not render anything instead. It also doesn't read the entity, and in development it warns once with `DRUXT_E02001` and notes it in the Druxt DevTools tab. A view display other than `default` that Layout Builder manages renders the `default` display's fields unless a `DruxtLayoutBuilder` component is installed, and development notes the fallback. Without a schema for the `default` display, it renders its own fields.

Its wrappers are named from `default` too, so a 1.x `…Full` wrapper for such a bundle needs the new name.
