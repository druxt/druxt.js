---
'@druxt/menu': patch
---

fix(#982): the items a menu's wrapper writes to `useDruxtMenu().model` render, as on 1.x. They were in the model, but the page kept Drupal's. A change of the menu's name or language replaces them, unless a parent binds `v-model`.
