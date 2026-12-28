---
'@druxt/menu': patch
---

fix(#982): `auto` looks for the menu source again after a Druxt cache clear, as the README says. The open page kept the source it had found before, so its menus were empty when Drupal no longer offered that source.
