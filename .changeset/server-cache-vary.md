---
'druxt': minor
'druxt-menu': minor
---

feat(#1017)!: the server cache keeps a response once for each value of the request headers Drupal's `Vary` header names.

The `cache.vary` option lists request headers that change Drupal's answer when its `Vary` header doesn't name them. A site that picks the language from the browser can set it to `['Accept-Language']`:

```js
export default {
  druxt: {
    cache: { content: true, vary: ['Accept-Language'] },
  },
};
```

`DruxtClient.processCache()` is deprecated and returns `null`. Fetch with `DruxtClient.get()` and its `cacheArea` option instead, which keeps the responses without `cache.content`.
