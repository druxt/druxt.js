---
'@druxt/client': patch
---

fix(#979): `servedLangcode()` reads a path under the default language's own langcode as the default language when `prefixes` lacks it.

With `prefixes: { fr: '' }` and `defaultLangcode: 'en'`, `/en/how-to` gave `fr`. It now gives undefined, as the read without a langcode goes under `/en`.
