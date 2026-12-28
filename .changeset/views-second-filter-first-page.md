---
'@druxt/views': patch
---

fix(#982): a second filter change made before the first one's rows arrive also goes back to the first page.

It asked for the page the view was on before both changes, which the new filter may not have. A page the parent changes with the filter still stays.
