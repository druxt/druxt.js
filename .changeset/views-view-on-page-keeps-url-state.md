---
'@druxt/views': minor
---

feat(#982): a view placed on a page keeps its exposed state in the URL's query, as 1.x did from 0.26.0.

A reload or a shared link then shows the same results. The names are 1.x's: `?filter[difficulty]=easy&sort=created&page=2`. The view opens with the values in the URL and writes each change back. It follows the back button, and its pager's controls are links.

`:settings="{ route: false }"` turns this off for a view, and `druxt.views.route: false` for every view. A parent that binds or passes `filters`, `sort` or `page` keeps that state itself, for as long as it does. The view reads a filter's named parts up to five levels deep, as on 1.x. The README's "The URL" section has the rules.
