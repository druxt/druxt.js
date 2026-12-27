---
'@druxt/core': patch
---

fix(#980): a request made with `auth: false` goes through the proxy without Drupal's session cookie, so Drupal answers it as an anonymous visitor.

With `auth.passwordSession` or `auth.credentials`, the browser holds a Drupal session beside the sign-in, and Drupal answered such a request as that user. A view whose configuration only the anonymous role may read now renders its rows in the same view mode after a click as on a full page load.

The client's requests while the visitor is signed out go without the cookie too, when the site's server has the sign-in. Drupal's own session routes, such as `/session/token`, and `/oauth/token` and `/oauth/authorize` keep the cookie, as they are about that session. To read with a Drupal session alone, use Nuxt's `$fetch`.
