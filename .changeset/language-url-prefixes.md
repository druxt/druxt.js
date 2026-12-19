---
'druxt': minor
'druxt-menu': minor
'druxt-router': minor
---

feat(#1054)!: each language is requested from Drupal under the URL prefix Drupal serves it at, such as `/jsonapi` for a default language without a prefix.

Druxt reads the prefixes at build. A prefix that is neither the langcode nor the default language's is read from `/jsonapi/decoupled/settings`. If Drupal doesn't publish `language.negotiation` there, set the prefix yourself:

```js
export default {
  druxt: {
    prefixes: { es: 'spanish' },
  },
};
```

A request without a langcode goes under the default language's prefix. Set `defaultLangcode` to choose that language.
