---
'@druxt/schema': patch
---

fix(#982): a language served under another language's langcode gets its own schemas, in the build and after a cache clear.

With `druxt.prefixes` of `{ en: 'english', fr: 'en' }`, the French schemas had the English labels.
