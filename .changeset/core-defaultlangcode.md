---
'@druxt/core': minor
---

feat(#980): `druxt.defaultLangcode` sets the language of a request that has no langcode, and the client gets it on the server and in the browser.

Unset, it is the langcode with an empty prefix in `druxt.prefixes`, or else the language of Drupal's unprefixed JSON:API. With every language under a prefix, such a request goes under the default language's prefix, as on druxt 0.26.0. It goes without a prefix when the build couldn't find that language, so set the option.

`useDruxtPageLangcode()` gives the langcode of the language served at the page's URL, or `undefined` for the default.

`NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE` and `NUXT_PUBLIC_DRUXT_PREFIXES`, a JSON object, set both when the site starts. A prefix the build did not have warns with `DRUXT_E01011`.
