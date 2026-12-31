---
'@druxt/schema': minor
---

feat(#982): a view schema has each field's storage settings in `settings.storage`, with its `cardinality`, as a form schema does.

A list's allowed values and a reference's target type are available to the default output that way. The field storage is read once per entity type. A schema's `config.thirdPartySettings` holds the display's third-party settings, such as Layout Builder's.
