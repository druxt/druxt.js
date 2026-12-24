---
'@druxt/core': minor
---

feat(#980): a contract's `empty()` hook says when the module has nothing to render, from its data, such as a menu with no links.

While it answers `true`, the module renders only a comment in place of its wrapper, its default slot and its element. A class, an `id` or a `wrapper` option the site set is dropped with it, without a Vue warning. The hook is read at render, so it follows the data.

A default slot the site passes still renders with the module's props, inside the element or wrapper that a `wrapper` option adds. A wrapper component of the site's has to render its own slot for that content to show.
