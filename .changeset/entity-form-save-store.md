---
'druxt-entity': minor
---

fix(#1019)!: saving a `DruxtEntityForm` stores the entity Drupal returns, and the rest of the page shows the saved entity.

A form saves to the translation it shows. That is the language of its `langcode` prop, or of the route when it has none. Earlier releases wrote to the default language. To keep a form on the default language, give it that language as its `langcode`.

Reset returns the form to the saved entity and discards unsaved edits.

A site's own fetch after a save can go, unless the site reads included resources. A save leaves those as they were loaded, and a fetch updates them.
