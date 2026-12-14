---
'druxt': minor
'druxt-blocks': patch
'druxt-breadcrumb': patch
'druxt-menu': patch
'druxt-router': patch
---

fix(#1115): a mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, as entities and views do. Until the answer arrives, it shows what it has.

Before, each kept what it fetched first until a prop, the language or the route changed. After a sign-out, an editor's menu links, blocks and breadcrumbs stayed on the page until a full page load. A menu also fetches again on a sign-in or sign-out without `druxt/clearCache`, as the menu store already flushes itself then. A menu, breadcrumb or router given its data by v-model still never fetches. Lookups of the same path made at once, such as by a router and a breadcrumb on a page without a query string, share one request.

A module of your own can do the same with the new `stored` setting. It returns a `key` for what the module shows, and whether the store still `held` it:

```js
export default {
  extends: DruxtModule,
  druxt: {
    stored: ({ $store, uuid }) => ({ key: uuid, held: !!$store.state.custom.items[uuid] }),
  },
};
```

A fetch that ends after the module's key or language changed leaves the module as it was, for the fetch that follows. A module of your own can check the same with the new `isFetchCurrent(lang)` method before it sets data from an answer.

The new `druxt/hasCollection` getter says whether `druxt/getCollection` would answer from the store, for a module that fetches a collection.
