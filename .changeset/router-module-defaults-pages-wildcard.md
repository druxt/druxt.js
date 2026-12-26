---
'@druxt/router': minor
---

feat(#982): the module's defaults, `pages` and `wildcard`, resolve below the settings Drupal publishes, so Drupal can change them.

Only the site's own options go into the public runtime config. With `pages` off, the router drops the pages of the site's own `pages/` directories and keeps a page a module registered, such as core's sign-in and callback pages. The wildcard route's `params.pathMatch` is an array of the path's segments, where 1.x gave one string.
