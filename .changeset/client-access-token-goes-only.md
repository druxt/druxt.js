---
'@druxt/client': minor
---

feat(#979): the access token goes only to the origin the client sends Drupal's requests to: the base URL's, or the page's own when the API is proxied.

So do the `Authorization`, `Proxy-Authorization` and `Cookie` headers set with `headers` or `addHeaders()`, such as a Basic `Authorization`. A request to another host is sent without them, and its 401 is returned as it is, with no refresh or retry. Other headers set with `headers` or `addHeaders()` go to every host, and a header passed to the request itself is sent as given.
