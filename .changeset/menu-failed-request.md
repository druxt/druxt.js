---
'druxt-menu': patch
---

fix(#1229): a menu whose JSON:API Menu Items request failed is asked for again by the next menu.

One failed request left the menu empty until the store was cleared. The page still renders without the menu.
