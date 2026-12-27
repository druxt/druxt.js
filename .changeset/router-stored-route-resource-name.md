---
'@druxt/router': patch
---

fix(#982): `getResourceByRoute()` reads the entity of a custom route type on a site with resource type names of its own, as in 1.x.

A stored route now has the name Drupal gives, such as `recipes`, as `entity.resourceName`, when it is not `<type>--<bundle>`. Without it, the router asked for `/jsonapi/node/recipe`, which such a site doesn't serve.
