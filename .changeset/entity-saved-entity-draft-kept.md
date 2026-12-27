---
'@druxt/entity': minor
---

feat(#982): a saved entity's draft is kept across a navigation, until a reset or a sign-in or sign-out. A save that returns the entity clears the edits it sent, and keeps any other edit.

A form that comes back to it shows its unsaved edits, and its status reads `Unsaved changes`. `druxt.editing.persistDrafts: false` closes the draft when the last form that shows it unmounts. A new entity's draft closes with its form, whatever `druxt.editing.persistDrafts` is. A loaded `DruxtEntity` follows the core store in the browser, so after a save it renders the saved values.
