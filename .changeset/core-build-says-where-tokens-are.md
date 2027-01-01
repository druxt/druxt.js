---
'@druxt/core': minor
---

feat(#980): with `druxt.auth` on and `druxt.proxy.api` off, the build says that a signed-in visitor's tokens are in cookies the page's scripts can read.

Set `druxt.proxy.api` to `true` to keep the tokens on the site's server. To keep them in the browser with no notice, set `druxt.auth.exposeToken` to `true`.
