---
'@druxt/site': minor
---

feat(#982): the theme is the prop, else `druxt.site.theme`, which the build reads from the block placements when the site sets none.

The regions are `druxt.site.regions` in their order, else the placements' regions, less `druxt.site.regionsHidden`. An empty list renders the page alone. The page renders where the theme's main block is placed. It renders after the regions when no rendered region has the block, or when the block's conditions hide it on that page. Development logs `DRUXT_E11004` when no rendered region has it. Until the regions arrive, 1.x rendered an empty `div` and 2.x renders no element.
