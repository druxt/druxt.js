---
'@druxt/blocks': minor
---

feat(#982): each core plugin has a bundled wrapper with no root element of its own, which the README lists with its classes.

Help, local actions, local tasks and status messages do not render anything. A wrapper hands off to `@druxt/entity`, `@druxt/menu`, `@druxt/breadcrumb` or `@druxt/views` by name, and does not render anything without it.
