---
'@druxt/menu': patch
---

fix(#982): `find()` and `findLinks()` match a letter that a language writes as two, so `ss` finds a title with `ß`, and `oe` one with `œ`.
