---
'@druxt/client': patch
---

fix(#979): with the tokens in the browser, a signed-out client with an `auth.logoutUrl` sends `X-Druxt-Auth: none` on every request to the page's own origin.

A site with `auth.passwordSession` or `auth.credentials` sets one. The Drupal session it opens is not closed when Drupal refuses a refresh the browser sent to it. Druxt's proxy now leaves that session's cookie off the client's requests, and Drupal answers as it does an anonymous visitor. A signed-in client, and one with no `logoutUrl`, send what they did before.
