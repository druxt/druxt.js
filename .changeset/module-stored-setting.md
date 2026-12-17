---
'druxt': minor
---

feat(#1115): the `stored` setting of `DruxtModule` makes a module of your own fetch again after `druxt/clearCache`.

It returns a `key` for what the module shows, and `held` for whether the store still has it:

```js
export default {
  extends: DruxtModule,
  druxt: {
    stored: ({ $store, uuid }) => ({ key: uuid, held: !!$store.state.custom.items[uuid] }),
  },
};
```

The `isFetchCurrent(lang)` method says whether an answer is still for the module's key and language. The `druxt/hasCollection` getter says whether `druxt/getCollection` would answer from the store.
