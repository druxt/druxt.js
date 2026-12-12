---
'druxt': minor
'druxt-menu': patch
---

feat(#1017): the server cache keeps a response once for each value of the request headers Drupal's `Vary` header names. Before, a response with a `Vary` header other than `Cookie`, `X-Consumer-ID`, `Accept-Encoding` or `Origin` wasn't kept at all.

The new `cache.vary` option lists request headers that change Drupal's answer when its `Vary` header doesn't name them. A site that picks the language from the browser can set it to `['Accept-Language']`:

```js
// nuxt.config.js
export default {
  druxt: {
    cache: { content: true, vary: ['Accept-Language'] },
  },
};
```

The cache now reads each request as Axios sends it, after every request interceptor has run. An Axios instance with an `async` request interceptor can use the cache from its first request. A header or token that an interceptor adds is seen whichever way it is added.

`cache.maxSize` now counts each response with its URL and headers, and about a kilobyte for the record of it, so many small responses can no longer take far more memory than the limit. Only requests Druxt makes use the cache, and a visitor's reload is answered from it like any other request.

A tenth of each cache area now holds responses that have been asked for once. A run of requests that are never repeated can no longer push out the pages visitors read, and a site gets more hits from the same `cache.maxSize`.

`DruxtClient.processCache()` is deprecated and returns `null`. A module that kept its own results there can fetch with `DruxtClient.get()` and the new `cacheArea` option, which keeps the responses without `cache.content`.
