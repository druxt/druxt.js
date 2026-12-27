---
'@druxt/menu': major
---

feat(#982)!: the `DruxtMenu` class and the Vuex store are gone.

`readMenu()` reads a menu, and `useDruxtMenuStore()` holds the links, with `get()` and `flush()` in place of `addEntities`, `flushEntities` and `getEntitiesByFilter`. `buildTree()` cuts a tree. `getMenuLinkUrl()` is gone: read a link's `url`. A read that fails other than with a 403 or a 404 rejects, where 1.x gave no entities. `get()` answers the menu's links, where the `druxtMenu/get` action answered entities.
