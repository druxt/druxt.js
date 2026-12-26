---
'@druxt/router': major
---

feat(#982)!: the methods druxt-router 0.18.0 deprecated are gone.

They are `DruxtRouter`'s `addHeaders`, `buildQueryUrl`, `checkPermissions`, `getIndex`, `getResource` and `getResources`, and the router store's `addEntity`, `getEntity` and `getResources`. The store's `entities` state went with them. The client and the Druxt store replace them.
