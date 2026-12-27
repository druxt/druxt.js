---
'@druxt/entity': patch
---

fix(#982): a form emits `error` when a field's own step fails before the save, such as creating a tag.

The field showed the error and the form didn't save, and a listener on the page was not told. The event has `{ errors }`, as for an empty required field.
