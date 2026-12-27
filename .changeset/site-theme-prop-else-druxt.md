---
'@druxt/site': minor
---

feat(#982): the theme is the prop, else `druxt.site.theme`, which the build reads from the block placements when the site sets none.

The regions are `druxt.site.regions` in their order, else the placements' regions, less `druxt.site.regionsHidden`. The page renders where the theme's main block is placed, and after the regions when none rendered holds it, with `DRUXT_E11004` in the log. Until the regions arrive, 1.x rendered an empty `div` and 2.x renders no element.
