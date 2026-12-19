---
'druxt-blocks': patch
---

fix(#1160): a content block renders again after `druxt/clearCache` when `blocks.query.fields` is set.

`DruxtBlock` now always requests `dependencies` along with `plugin`, `region`, `settings`, and `theme`, so the block fetched after a flush keeps the content block reference its content renders.
