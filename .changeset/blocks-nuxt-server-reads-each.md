---
'@druxt/blocks': minor
---

feat(#982): the Nuxt server reads each theme's block placements from Drupal once per language, and holds them until a Druxt cache clear.

It reads with the build's credentials when they are set. A placement keeps the attributes a block renders from, and `query.fields` adds others, where 1.x limited them. `DruxtBlockRegion` and `DruxtBlock` read them from the site, never from Drupal, and the browser's bundle contains no placement. A region checks each placement's `request_path`, language, `entity_bundle` and `node_type` conditions as Drupal does, and shows a block with an empty Pages setting, which 1.x hid. A placement with any other condition is hidden, and development notes it, unless `druxt.blocks.visibility.unknown` is `show`.

A cache clear in the browser reads them again, with the menu of each menu block.
