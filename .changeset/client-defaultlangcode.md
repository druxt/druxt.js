---
'@druxt/client': minor
---

feat(#979): a request without a langcode goes under the default language's prefix. Set `defaultLangcode` to choose that language.

With `prefixes: { en: 'en', es: 'es' }` and `defaultLangcode: 'en'`, `getCollection('node--recipe')` asks `/en/jsonapi`, as druxt 0.26.0 does. `urlPrefix()` gives that prefix for no argument, and an empty string or `null` is no argument. Without `defaultLangcode`, such a request is unprefixed.
