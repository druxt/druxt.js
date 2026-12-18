---
'druxt-views': patch
---

fix(#1135): a view shows the results for its latest filter, page or sort when two changes come within Nuxt's `fetchDelay`, 200ms by default.

The second change was never requested, and the view and its URL showed the new filter or page over the old results.
