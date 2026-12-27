---
'@druxt/entity': patch
---

fix(#982): a form records a value that a component sets in place, as in `model.value.attributes.title = 'About'`.

Such an edit was sent by the form's own save. It was not in the draft, and the form didn't show `Unsaved changes`. A visit to another page lost it.
