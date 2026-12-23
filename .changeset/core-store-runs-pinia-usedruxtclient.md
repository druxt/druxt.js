---
'@druxt/core': minor
---

feat(#980): the store runs on Pinia, and `useDruxtClient()` gives a component the configured client.

`useDruxtStore()` is auto-imported, and its `peekResource()` and `peekResources()` read what is in the store, with no request, during a render. A module's model is Vue's `useModel()`. A wrapper reads it with `defineModel()`, and a contract's `restore()` hook sets it again in the browser after hydration.
