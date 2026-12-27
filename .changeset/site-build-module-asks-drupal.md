---
'@druxt/site': minor
---

feat(#982): at build the module asks Drupal for the theme and the branding, and falls back when either is missing.

The log has a line for each fallback, and the build continues. The line is `DRUXT_E11002` when the placements don't give a default theme. It is `DRUXT_E11003` when Drupal does not publish decoupled settings or refuses the build's reader. `@druxt/blocks/placements` exports the placements reader the site's build uses.
