---
'@druxt/breadcrumb': minor
---

feat(#982): `DruxtBreadcrumb` builds a page's trail from the Decoupled Router, or from a menu's active trail.

The router trail looks up the page and every path above it at once. The menu trail needs a `menu` prop and `@druxt/menu` installed. The home crumb's text is `druxt.breadcrumb.homeLabel`, a string or a map by langcode. Without it, a menu trail takes the menu's front page link, and a router trail says `Home`, where 1.x read the front page's route label. A page outside the menu ends its trail with its own title. `useDruxtBreadcrumb()` gives a wrapper the crumbs, the current crumb and each level with its siblings.
