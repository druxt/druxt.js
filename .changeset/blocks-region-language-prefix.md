---
'druxt-blocks': patch
---

fix(#1154): a block limited to some pages shows on those pages under a language prefix that isn't the langcode.

With `prefixes: { es: 'spanish' }`, a block limited to `/recipes` now shows on `/spanish/recipes`. The prefix is matched as a whole path segment.
