---
'druxt-views': minor
---

feat(#1043): a view writes its exposed filters, its page and its sort to the URL query as they change, so reloading the page or sharing its link shows the same results.

Before, the URL kept only the keys it held when the view opened. A value that goes back to its default is removed. The rest of the query stays as it is. A change the view writes itself, such as a filter, doesn't add an entry to the browser history. The pager's and the sorts' links add one, as they did before, so the back button returns to the previous page of results. A pager link now only changes the URL, and the view follows it, so a link opened in a new tab leaves the page in the current tab as it is.

On a page with more than one view, each view keeps to what Drupal gives it. Its page goes in its pager's place in `page`, so `?page=0,2` is page 2 for pager 1, and its exposed filters go under their identifiers. Views share a filter only when their filters have the same identifier, and a view that writes the URL follows a change another view makes to it. Give each view's pager its own ID in the view's pager settings. `:settings="{ route: false }"` keeps a view out of the URL, its pager and sorts included, and `views.route: false` in `nuxt.config.js` turns it off for every view. A view with the setting off still opens with the values its own keys hold in the URL, and a new display opens at its pager's page there. Otherwise it neither writes to the URL nor follows a change to it.

Filters show in the address bar as `?filter[difficulty]=easy`, as on Nuxt 3, rather than with the brackets written as `%5B` and `%5D`. The module sets the router's `stringifyQuery` to one that leaves `[` and `]` as they are and encodes everything else as Vue Router 3 does. It leaves the router alone when the site sets its own `router.stringifyQuery` in `nuxt.config.js`, or sets `views.route: false`.

On a site built with `nuxt generate`, a view now opens at the page, filter and sort in the URL. Before, it showed the first page of results whatever the URL held.

For a view that writes the URL, a URL that changes while its results load, as with the back button, now shows the results for the new URL. Before, the view could keep the results of the request that was already running.
