---
'@druxt/core': minor
---

feat(#980): a module's data is keyed by its name, language and inputs, so `nuxt generate` gives every page its own data and two modules with the same inputs share one request.

Each one that did not make the request restores the shared data and calls `restore()`, in a server render as in the browser. A menu in the header and the footer then renders in both. A `refresh()` runs the read of the module it is called on, whichever of them made the request.
