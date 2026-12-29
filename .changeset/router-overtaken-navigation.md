---
'@druxt/router': patch
---

fix(#982): when a visitor goes to another page while the first one loads, the router store keeps the route the newer page set.

The page left behind could end its load last. Menus, breadcrumbs and blocks then showed the state of a page that was not on screen.

The router also drops the error and the redirect of the page left behind, even when the newer page has no Druxt route middleware. A newer page that doesn't set a route leaves the store with the last one resolved. That can be the route left behind.

A `<DruxtRouter v-model>` renders the last route its parent gave, also when the wrapper of an earlier one was still loading.
