---
'druxt': patch
---

fix(#1227): `DruxtClient` asks for a language's JSON:API index at a path from the root when it has no base URL.

A client made in the browser with `proxy.api` on and no Axios instance asked for `en/jsonapi`, relative to the current page.
