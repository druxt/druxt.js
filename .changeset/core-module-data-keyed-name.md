---
'@druxt/core': minor
---

feat(#980): a module's data is keyed by its name, language and inputs, so `nuxt generate` gives every page its own data and two modules with the same inputs share one request.

Each of them restores the shared data and calls `restore()`, in a server render as in the browser, so a menu in the header and the footer renders in both.
