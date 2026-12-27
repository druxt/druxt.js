---
'@druxt/core': minor
---

feat(#980): `druxt.defaultLangcode` sets the language of a request that has no langcode, and the client gets it on the server and in the browser.

Unset, it is the langcode with an empty prefix in `druxt.prefixes`, or else the language of Drupal's unprefixed JSON:API. On a site with every language under a prefix, such a request now goes under the default language's prefix, as on druxt 0.26.0.

The language of a page is the one served at its URL, and `useDruxtPageLangcode()` gives it: `defaultLangcode` is for a read with no page.

`NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE` and `NUXT_PUBLIC_DRUXT_PREFIXES`, a JSON object, set both when the site starts. A prefix the build did not have warns with `DRUXT_E01011`.
