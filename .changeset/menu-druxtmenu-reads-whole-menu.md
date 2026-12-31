---
'@druxt/menu': minor
---

feat(#982): `DruxtMenu` reads a whole menu once per name and language, and two instances of it, such as in a header and a footer, share that read.

Each instance cuts the tree to its own `depth`, `minDepth`, `maxDepth` and `parentId`. `druxt.menu.source` reads the links from Drupal core's linkset endpoint, JSON:API Menu Items or menu link content. The default, `auto`, asks in that order and keeps the first that answers for the process, until a cache clear. With `druxt.proxy.api` on, the site proxies the linkset endpoint under each language prefix.
