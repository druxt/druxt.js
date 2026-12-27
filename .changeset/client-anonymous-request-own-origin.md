---
'@druxt/client': patch
---

fix(#979): with the tokens in the browser, a request made with `auth: false` to the page's own origin sends `X-Druxt-Auth: none`, as it does with `auth.session`.

The read that is repeated without a token, after Drupal refuses a refresh, sends it too. Druxt's proxy then leaves Drupal's session cookie off, and Drupal answers as it does an anonymous visitor. A request to another origin has no such header.
