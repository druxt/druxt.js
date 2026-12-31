---
'@druxt/blocks': minor
---

feat(#982): the core plugins that the README lists each have a bundled wrapper with no root element of its own.

Help, local actions, local tasks and status messages do not render anything. A wrapper hands off to `@druxt/entity`, `@druxt/menu`, `@druxt/breadcrumb` or `@druxt/views` by name, and does not render anything without it.
