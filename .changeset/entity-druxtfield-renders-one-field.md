---
'@druxt/entity': minor
---

feat(#982): `DruxtField` renders one field on its own, from `type`, `uuid` and `field` in place of `schema`, for Layout Builder field blocks and views fields rows.

It reads the field's schema from the display schema and the field from the store. That is one small request alone, and none beside a `DruxtEntity` of the same entity that read the field. Standalone fields of one entity read in the same tick share one request, for the union of their fields.
