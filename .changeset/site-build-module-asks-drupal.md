---
'@druxt/site': minor
---

feat(#982): at build the module asks Drupal for the theme and the branding, and falls back when either is missing.

The build continues, and logs `DRUXT_E11002` when the placements don't give a default theme. It logs `DRUXT_E11003` when Drupal does not publish decoupled settings or refuses the build's reader. When the build cannot sign in or reach Drupal, it logs one `DRUXT_E11002` line and does not check the settings. `@druxt/blocks/placements` exports the placements reader the site's build uses.
