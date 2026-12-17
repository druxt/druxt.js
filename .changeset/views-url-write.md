---
'druxt-views': minor
---

feat(#1043): a view writes its exposed filters, page and sort to the URL query as they change, and a reload or a shared link shows the same results.

A filter change doesn't add a browser history entry. The pager's and the sorts' links add one. On a page with several views, give each view's pager its own ID in Drupal.

To keep a view out of the URL, pass it `:settings="{ route: false }"`, or set `views.route: false` in `nuxt.config.js` for every view. Filters show in the address bar as `?filter[difficulty]=easy`. The module sets `router.stringifyQuery` for that unless the site sets its own.
