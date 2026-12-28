---
'@druxt/core': patch
---

fix(#980): a request made with `auth: false` goes through the proxy without Drupal's session cookie. Drupal answers it as an anonymous visitor, unless the request sets an `Authorization` header.

With `auth.passwordSession` or `auth.credentials`, the browser holds a Drupal session beside the sign-in, and Drupal answered such a request as that user. A view whose configuration only the anonymous role may read now renders the same rows after a click as on a full page load.

With the sign-in on the site's server, a signed-out visitor's requests go without the cookie too. Drupal's own session routes, such as `/session/token`, and `/oauth/token` and `/oauth/authorize` keep the cookie, as they are about that session. To read with a Drupal session alone, use Nuxt's `$fetch`.
