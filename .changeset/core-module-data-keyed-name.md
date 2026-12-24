---
'@druxt/core': minor
---

feat(#980): a module's data is keyed by its name, language and inputs. Modules with the same inputs share one request, on a page or across the pages of `nuxt generate`. Data that depends on the page needs an input that does.

They share it when both render through a wrapper, or neither does. A module whose contract has neither `watch()` nor `key()` shares with no other.

Each module that did not make the request restores the shared data and calls `restore()`, in a server render as in the browser. A menu in the header and the footer then renders in both. A `refresh()` runs the read of the module it is called on, whichever of them made the request.
