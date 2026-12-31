---
'@druxt/schema': minor
---

feat(#982): an entity type with no page of its own, such as `oauth2_token`, is left without a synthesized schema.

`druxt.schema.withoutPages` adds the site's own such types to Druxt's list.
