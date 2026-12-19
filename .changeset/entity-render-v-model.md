---
'druxt-entity': minor
---

feat(#1019): an entity bound with `v-model` stays the parent's value, and the store doesn't replace it.

The component doesn't fetch the value, after `druxt/clearCache` included. Updating it is the parent's job. `dirty` stays `false`, and the component's own `entity` is a copy of the value with any edits made to it.
