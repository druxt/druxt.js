---
'@druxt/entity': minor
---

feat(#982): the module installs `@druxt/router` and registers `DruxtRouterEntity`, which renders an entity route's entity through `DruxtEntity` in the `full` view mode, under the URL's language prefix, never the entity's own langcode.

A route with no entity does not render anything, with one warning in development. A site's own `DruxtRouterEntity` replaces it.
