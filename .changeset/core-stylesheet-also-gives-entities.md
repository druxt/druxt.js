---
'@druxt/core': minor
---

feat(#980): the stylesheet also gives entities and fields readable defaults, in the `druxt` cascade layer, so any rule the site writes outside a layer takes precedence.

A hidden field label's rule is outside the layer, so a site rule can't reveal it to sighted readers by accident. A production build has none of it.
