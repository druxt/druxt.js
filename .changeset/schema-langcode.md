---
'@druxt/schema': minor
---

feat(#982): `useDruxtSchemaStore().get()` and `useDruxtSchema()` take a `langcode`, and give the schema with that language's labels.

A wrapper that asked for a schema by langcode on druxt-schema 0.13.0 can pass a `langcode` again. It is turned into the URL prefix the site serves the language under, such as `spanish` for `es`. A `prefix` is still taken as it is. In a Node script, `getSchemaById(id, { langcode })` reads the schema in that language again.

```js
const schema = await useDruxtSchemaStore().get({ resourceType: 'node--recipe', langcode: 'es' })
```
