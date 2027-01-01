---
'@druxt/core': minor
---

feat(#980): `druxt.defaultLangcode` sets the language of a request that has no langcode, and the client gets it on the server and in the browser.

Unset, it is the langcode with an empty prefix in `druxt.prefixes`, or else the language of Drupal's unprefixed JSON:API. With every language under a prefix, such a request goes under the default language's prefix, as on druxt 0.26.0. When the build couldn't find that language, set the option. When it couldn't read any, set `druxt.prefixes` too.

`useDruxtPageLangcode()` gives the langcode of the language served at the page's URL. The default language's is `undefined` unless the route has it.

`NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE` and `NUXT_PUBLIC_DRUXT_PREFIXES`, a JSON object, set both when the site starts. A prefix the build did not have warns with `DRUXT_E01011`.
