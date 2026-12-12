---
'druxt': minor
---

feat(#1017): a `cache.vary` setting lists the request headers that change Drupal's answer, and the process cache on the server stores a separate response for each value of them. A site whose Drupal picks the language from `Accept-Language` sets:

```js
export default {
  druxt: {
    cache: { vary: ['Accept-Language'] },
  },
};
```

Requests that send different values for a listed header no longer share a cached response, and a response whose `Vary` header includes a listed header can now be cached. Values are compared as sent. The exceptions are `Accept-Charset`, `Accept-Encoding` and `Accept-Language`, where case and list spacing are ignored.

Each value takes a share of `cache.maxSize`, and a cache area keeps at most 32 of them. On a server render, `@nuxtjs/axios` passes on the visitor's own `Accept-Language`. List a header only when Drupal's answer depends on it. A site that leaves `cache.vary` unset isn't affected.

The cache reads each listed header as the request would send it: from the Axios defaults, or as set by a request interceptor or a `transformRequest`. An interceptor that can't be run ahead of the request, such as an `async` one, could set a listed header to any value. An Axios instance with such an interceptor doesn't use the process cache while `cache.vary` lists headers. `@nuxtjs/auth-next` adds such an interceptor.
