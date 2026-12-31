---
'@druxt/blocks': major
---

feat(#982)!: `DruxtBlocksBlockMixin` and `DruxtBlocksRegionMixin` are gone.

A wrapper declares `druxtBlockProps` or `druxtBlockRegionProps` and calls `useDruxtBlock()` or `useDruxtBlockRegion()`. `useDruxtBlockVisibility()` checks a placement against the page, as a region does.
