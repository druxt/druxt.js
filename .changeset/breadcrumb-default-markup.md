---
'@druxt/breadcrumb': major
---

feat(#982)!: without a wrapper, the trail renders as `nav.druxt-breadcrumb > ol.druxt-breadcrumb__items`, in place of 1.x's markup.

The current page is the last item, with `aria-current="page"`. A trail with no crumbs renders no element.
