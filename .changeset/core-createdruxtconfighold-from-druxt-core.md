---
'@druxt/core': minor
---

feat(#980): `createDruxtConfigHold()`, from `@druxt/core/server`, holds site configuration read from Drupal once per build and key.

The configuration is held in Nitro storage until a Druxt cache clear, with shared concurrent reads and a window for a failed one. On a storage that instances share, one clear is for every instance. A hold's name, with no colon or slash, keeps its keys apart from another's, and a read of `undefined` is held as `null`. Each consumer clears its own hold on the `druxt:cache:clear` Nitro hook, as entity does for Drupal's date formats, which it holds under the name `date-formats`.
