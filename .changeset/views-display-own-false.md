---
'@druxt/views': patch
---

fix(#982): `displayOption()` reads an option that a display overrides with `false` or with nothing, as Drupal does.

Drupal lists what a display overrides under `defaults` in its options. `displayOption()` looked for the list beside them, and gave the default display's value. The `DruxtViewConfig` type now has `defaults` in the options too.
