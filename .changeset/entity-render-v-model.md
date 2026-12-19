---
'druxt-entity': minor
---

feat(#1019): an entity given with `v-model` stays the parent's value, and the store doesn't replace it.

This applies while the value is an object. With `null` or `undefined` and a `uuid`, the component loads the entity itself.

The component doesn't fetch the parent's value, after `druxt/clearCache` included. Updating it is the parent's job. `dirty` stays `false`, and the component's own `entity` is a copy of the value with any edits made to it.
