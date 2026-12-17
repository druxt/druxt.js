---
'druxt-views': patch
---

fix(#1135): a view shows the results for its latest filter, page or sort when two changes come close together. Nuxt holds a fetch for its `fetchDelay`, 200ms by default, and a change made in that time after the results had arrived was never asked for. The view, and its URL, showed the new filter or page over the old results.

It was easiest to hit by using the pager as soon as a page loaded, or by stepping through a filter's select with the keyboard.
