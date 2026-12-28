---
'@druxt/menu': patch
---

fix(#982): links of one weight are in Drupal's order, in every visitor's browser.

The server sorted them by the rules of its language, and the browser by the rules of the visitor's. Links could then change places as the page loaded. Drupal compares the titles by their characters' codes, which puts `Zebra` before `apple`. A menu with titles of mixed case and one weight now has that order too, as on 1.x with JSON:API Menu Items.
