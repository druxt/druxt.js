---
'@druxt/blocks': major
---

feat(#982)!: a placement with a condition the frontend cannot check, such as a role, is hidden from every visitor.

1.x read the placements with each visitor's own access, and Drupal listed such a block to the visitors who might see it. The placements are now the same for each visitor. `druxt.blocks.visibility.unknown: 'show'` shows such a block to every visitor, an anonymous one too, unless a path, language or entity condition hides it.

To show a block to some visitors only, render it from the site's own code, with a placement given to `DruxtBlock` as `block`. A region's wrapper gets a slot for each visible block, where 1.x gave one for each placement.
