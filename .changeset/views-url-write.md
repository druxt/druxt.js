---
'druxt-views': minor
---

feat(#1043)!: a view writes its exposed filters, page and sort to the URL query as they change, and a reload or a shared link shows the same results.

A filter change doesn't add a browser history entry. The pager's and the sorts' links add one. On a page with several views, give each view's pager its own ID in Drupal. Views with the same exposed filter identifier still share its value.

To keep a view out of the URL, pass it `:settings="{ route: false }"`, or set `druxt.views.route: false` in `nuxt.config.js` for every view. A view with the setting off still reads the URL when it opens. The module sets `router.stringifyQuery`, unless the site sets its own, so filters read as `?filter[difficulty]=easy`.
