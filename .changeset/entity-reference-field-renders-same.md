---
'@druxt/entity': minor
---

feat(#982): a reference field renders the same markup on the server and in the browser, so a page with one hydrates without a mismatch.

Reference labels always render through a nested `DruxtEntity`, which costs no request when the entity is already in the store, and a relationship's form summary does the same. A field with a hidden label doesn't add an empty comment to the markup.
