---
'@druxt/router': patch
---

fix(#982): when a visitor goes to another page while the first one loads, the router store keeps the newer page's route.

The page left behind could end its load last. Menus, breadcrumbs, blocks and anything else that reads `useDruxtRouterStore().route` then showed the state of a page that was not on screen. An error of the page left behind isn't shown over the newer page either, and its redirect isn't followed. That holds when the newer page is one of the site's own, without Druxt's route middleware.

A `<DruxtRouter v-model>` renders the last route its parent gave, also when the wrapper of an earlier one was still loading.
