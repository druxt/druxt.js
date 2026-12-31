---
'@druxt/views': major
---

feat(#982)!: a view renders the default controls for what its display exposes: `DruxtViewFilters`, `DruxtViewSorts` and `DruxtViewPager`, in place of 1.x's `DruxtViewsFilters`, `DruxtViewsSorts` and `DruxtViewsPager`.

They are plain components, and 1.x's wrappers for each of them are gone. A view's wrapper places them through the `filters`, `sorts` and `pager` slots.

The sorts render whenever the display exposes one, each as a button, and a new sort goes back to the first page.
