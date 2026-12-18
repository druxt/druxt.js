---
'druxt-schema': minor
'druxt-entity': patch
---

feat(#1056): field labels and descriptions show in the entity's language, such as `Tiempo de preparación` on a Spanish recipe.

Druxt reads each language's labels at build, and druxt-entity's `DruxtEntity` applies them for its `langcode`. A wrapper that calls `druxtSchema/get` can pass a `langcode`. On a server, `getSchemaById()` takes a `langcode` option and `getLabels()` returns the labels a language translates. It leaves out a label that matches the default language's, and returns none for the default language:

```js
const schema = await druxtSchema.getSchemaById('node--recipe--default--view', { langcode: 'es' });
const labels = await druxtSchema.getLabels('es');
```
