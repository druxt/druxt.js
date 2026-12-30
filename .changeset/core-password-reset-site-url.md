---
'@druxt/core': patch
---

fix(#980): a password reset link has the address of `druxt.siteUrl`, or Drupal's own.

Drupal writes the link in its mail for the address it is told. With `druxt.siteUrl` set, the site's server sends its host and scheme in `X-Forwarded-Host` and `X-Forwarded-Proto`. With none set it leaves both headers off, and the link has Drupal's own address. Both headers came from the request before. Set `druxt.siteUrl` when Drupal lists the site's server in `reverse_proxy_addresses`, to keep the site's address in the link.
