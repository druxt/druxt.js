---
'@druxt/views': major
---

feat(#982)!: a view's own route keeps its filters, sort and page in the URL under Drupal's names.

This is so for a Drupal Views page and for a `druxt.views.pages` route. A 1.x link such as `?filter[difficulty]=easy&sort=created` opens the view unfiltered, in its default order. Write it with the names Drupal's own pages use:

```text
/recipes?difficulty=easy&sort_by=created&page=1
```

A view placed on a page keeps 1.x's names.
