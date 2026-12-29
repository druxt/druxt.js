---
'@druxt/menu': patch
---

fix(#982): the items a menu's wrapper writes to `useDruxtMenu().model` render in the browser, as on 1.x. They were in the model, but the page kept Drupal's. A change of the menu's name or language replaces them, and so does a flush of the menus, unless a parent binds `v-model`. The server renders Drupal's items.
