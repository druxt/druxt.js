---
'@druxt/schema': major
---

feat(#982)!: add `@druxt/schema`, the schema module for Nuxt 4, in place of `druxt-schema`.

It needs Nuxt 4.4.4 or later, and declares it as a `nuxt` peer dependency. `DruxtSchemaStore({ store })` is gone, as the module registers its Pinia store itself. The store's state is `schemas[prefix][id]`, where 1.x had `schemas[id]`.

BREAKING CHANGE: install `@druxt/schema` in place of `druxt-schema`.
