---
'@druxt/core': minor
---

feat(#980): the store runs on Pinia, and `useDruxtClient()` gives a component the configured client.

Pinia is a peer dependency of core, router, schema, entity, menu and views. A site then has one copy of it. A Yarn site adds it with `yarn add pinia`.

`useDruxtStore()` is auto-imported, and its `peekResource()` and `peekResources()` read what is in the store, with no request, during a render. A module's model is Vue's `useModel()`. A wrapper reads it with `defineModel()`, and a contract's `restore()` hook sets it again in the browser after hydration.

A stored collection's key is no longer the md5 of its query. Flush a collection by the `query` it was fetched with. For one fetched with no query, pass `query: ''`: with no `query`, every collection of the type is flushed.
