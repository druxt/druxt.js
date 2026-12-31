---
'@druxt/core': minor
---

feat(#980): the Druxt tab in Nuxt DevTools has a Connection section, with the connection settings in use and who is signed in.

It lists `baseUrl`, `siteUrl`, the JSON:API endpoint, whether `proxy.api` is on, and whether the tokens are on the site's server or in the browser. For the visitor, it has the name, the user ID and how the sign-in is kept. It doesn't show a token or a secret, or the user name and password of a URL. The Settings section leaves them out of `siteUrl` too. Vue DevTools and the console summary have the section too.
