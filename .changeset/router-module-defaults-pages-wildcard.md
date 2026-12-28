---
'@druxt/router': minor
---

feat(#982): the module's defaults, `pages` and `wildcard`, resolve below the settings Drupal publishes, so Drupal can change them.

Only the site's own options go into the public runtime config. With `pages` off, the router drops the pages of the site's own `pages/` directories and keeps a page a module registered, such as core's sign-in and callback pages. A site page nested in a kept page is dropped too, and a page nested in a dropped one goes with it.

`pages` is on when the site, or a layer it extends, has a `pages/` directory.
