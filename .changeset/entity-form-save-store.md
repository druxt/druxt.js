---
'druxt-entity': minor
---

fix(#1019)!: saving a `DruxtEntityForm` stores the entity Drupal returns, and the rest of the page shows the saved entity.

A form saves to the translation it shows. That is the language of its `langcode` prop, or of the route when it has none. Earlier releases wrote to the default language. A form given the default language as its `langcode` shows and saves the default language's entity.

Reset returns the form to the saved entity and discards unsaved edits.
