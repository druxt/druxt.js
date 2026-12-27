---
'@druxt/entity': patch
---

fix(#982): a field called `value`, which a wrapper reads as `entity.attributes.value`, is now requested.

The build took the name for the `.value` of the `fields` ref and dropped it.
