---
'@druxt/core': minor
---

feat(#980): a module's data is keyed by its name, language and inputs. Modules with the same inputs can share a request, on a page or across pages of `nuxt generate`. Data that depends on the page needs an input that does.

They share it when both render through a wrapper, or neither does. A module whose contract has neither `watch()` nor `key()` shares with no other.

Each other module restores the shared data and calls `restore()`, on the server as in the browser. A `restore()` answering `false` reads again, once for each key, unless an instance in the same app made the read. A `refresh()` runs the read of the module it is called on, whichever of them made the request.
