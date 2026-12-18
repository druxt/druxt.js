---
'druxt-entity': minor
---

fix(#1140)!: a field in a form or another view mode no longer takes the data of the same field elsewhere on a full static page.

A field's fetch key ends with its view mode and schema type, as in `DruxtField:node--recipe:<uuid>:field_ingredients:default:view:0`. A test or selector that matches a field's whole `data-fetch-key` needs the new ending.
