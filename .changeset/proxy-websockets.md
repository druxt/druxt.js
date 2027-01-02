---
'druxt': patch
---

fix(#1228): the API and files proxies no longer forward WebSocket requests. With one of them on, a request that was reset could stop the Nuxt server.

A proxy that your site or another module adds is unchanged, and the server can still stop while one has WebSockets on. Set `ws: false` on each proxy that doesn't need them.

Each proxy Druxt adds to Nuxt's `proxy` setting was a string. It is now an object, or a pair in the array form. Check any code that reads `options.proxy`.
