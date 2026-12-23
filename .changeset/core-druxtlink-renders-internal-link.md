---
'@druxt/core': minor
---

feat(#980): `druxtLink()` renders an internal link through a custom `NuxtLink` around Druxt's own `a`, so no router active class reaches it, and a module's own classes and `aria-current` show which link is current.

An `onClick`, `onPointerenter` or `onFocus` passed in its attributes runs before its own, and a click whose default the handler prevents stays on the page.
