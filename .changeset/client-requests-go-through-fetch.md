---
'@druxt/client': major
---

feat(#979)!: requests go through the Fetch API: the `fetch` and `headers` options replace the Axios instance, and an `axios` option is ignored.

A request's `params`, `headers` and `validateStatus` options work as they did. Any other Axios request option is ignored with one warning, such as `timeout`, or the Basic credentials of `auth`, which go in an `Authorization` header. A response's `headers` is a Fetch `Headers`, read with `headers.get()`.

The 0.25.0 cache behaviour carries over: the Cache-Control-aware process cache, the bypass for credentialed and session-cookie requests, `cache.ttl` and `clearCache()`. `processCache()`, which 0.26.0 deprecated, is gone. For a document the cache did not keep, `cacheLifetime()` gives the time its own `Cache-Control` allows, where 0.26.0 gave 0.
