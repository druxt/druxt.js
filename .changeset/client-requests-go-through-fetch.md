---
'@druxt/client': major
---

feat(#979)!: requests go through the Fetch API: the `fetch` and `headers` options replace the Axios instance, and an `axios` option is ignored.

The 0.25.0 cache behaviour carries over: the Cache-Control-aware process cache, the bypass for credentialed and session-cookie requests, `cache.ttl` and `clearCache()`.
