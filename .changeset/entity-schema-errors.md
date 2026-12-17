---
'druxt-entity': patch
'druxt-schema': patch
---

fix(#836): in development, druxt-entity's `DruxtEntity` says why an entity's display settings failed to load.

The panel shows the resource type and the mode. It also shows the error, such as a 403, when the display exists but couldn't be loaded. Production builds are unchanged.
