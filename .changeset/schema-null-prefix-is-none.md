---
'@druxt/schema': patch
---

fix(#982): `useDruxtSchema()` reads a `prefix` of `null` as none given, and uses the context's `langcode` or the page's language.

It loaded the default language's schema for it. The empty string still means the language served with no prefix.
