---
'@druxt/views': minor
---

feat(#982): `druxt.views.pages` gives a view a route of its own.

A route pattern specifies the view and the display, and the path parameters that feed its contextual filters. It also specifies whether its exposed filters, sort and page are kept in the URL's query.

A view's own route, a Drupal Views page too, keeps that state under Drupal's names, such as `?difficulty=easy&sort_by=created&page=1`. 1.x used `filter[difficulty]`, `sort` and the pager's place in `page` there.
