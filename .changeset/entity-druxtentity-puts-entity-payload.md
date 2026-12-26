---
'@druxt/entity': minor
---

feat(#982): `DruxtEntity` puts its entity in the payload by reference: its type, id, language prefix and included resources, which the core store contains.

It puts its schema there by id, which the schema store contains. A recipe page's payload on the Umami backend went from 42.9 kB to 32.8 kB. An entity from `v-model` and a form's are stored as copies, and a prerender stores the copies as well, for a static site's client navigation. A module's state is `entity`, `display` and `notice`, and the contract exposes `model` and `schema` itself.
