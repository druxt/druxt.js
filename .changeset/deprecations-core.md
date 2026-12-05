---
'druxt': minor
---

feat(#1101): a deprecation warning now links to its own entry on the deprecations page, and is printed once instead of on every use. `DruxtClass` warns that it is deprecated, as `DruxtComponentMixin` already did.

The deprecations page is generated from the same records the warnings print, so the two say the same thing.
