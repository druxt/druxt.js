---
'@druxt/entity': minor
---

feat(#982): the `h1` claims the page's title through core's `useDruxtPageTitle()`, so it is left out while another component, such as the page title block, holds it.

When the route has an entity, only that entity claims it. On a route without one, such as a site's own page, the first full entity claims it. Block content passes `pageTitle: false` to stay out, and `pageTitle: true` claims it whatever the route names, while no other component holds it.
