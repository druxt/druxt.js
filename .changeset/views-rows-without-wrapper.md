---
'@druxt/views': major
---

feat(#982)!: a view without a wrapper renders its rows, where 1.x did not render anything.

A view with no rows renders no element, where 1.x rendered its wrapper. A display with an exposed form, an empty area or a pager on a later page still renders.
