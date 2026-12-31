---
'@druxt/entity': patch
---

fix(#982): a `DruxtEntityForm` on the page saves again after a sign-in or a sign-out closed its draft.

The form of a new entity, or one bound with `v-model`, keeps the values on screen, and its draft opens again on the next edit or submit. Before, every submit ended in `Request failed`. A form that loads its entity by `uuid` shows the entity without the earlier edits, and keeps what is typed from then on.

A sign-in or a sign-out can also come while a save of a saved entity runs. The form then leaves the save's answer out, and doesn't emit `submit` or `error`.
