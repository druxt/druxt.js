---
'@druxt/core': minor
---

feat(#980): `druxt.forwardHeaders` lists the visitor's request headers that a server render sends Drupal, such as `['accept-language']`. It forwards none by default. A value longer than 256 characters is not sent.

The router's lookup and every other request for the page carry them, and the rendered page names them in its `Vary`. The build stops with `DRUXT_E01010` for a header that is never forwarded, such as `Cookie`. 1.x forwarded a visitor's request headers to Drupal through `@nuxtjs/axios`. Each header `cache.vary` names is forwarded too, as 0.26.0 forwarded it, except one that is never forwarded, such as `Cookie`, which the build warns of. `NUXT_DRUXT_FORWARD_HEADERS` replaces the whole list at runtime, those of `cache.vary` included, as names separated by commas.
