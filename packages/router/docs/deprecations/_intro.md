## What is not deprecated

The routing methods themselves (`getRoute`, `getResourceByRoute` and `getRedirect`) are not deprecated, and routing
state (`route`, `routes` and `redirects`) stays in the `druxtRouter` store. Only the pass-through methods that mirror
`DruxtClient`, and the store members that hold resources, are.

Resources belong in the [DruxtStore](/explanation/druxt-store), which caches and de-duplicates them for every module:

```js
// Deprecated.
await this.$store.dispatch('druxtRouter/getEntity', query);

// Use the DruxtStore.
await this.$store.dispatch('druxt/getResource', { type, id });
```
