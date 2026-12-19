---
'druxt': minor
'druxt-router': minor
---

fix(#1065)!: a page under a language prefix loads in that language, and `/es/recipes` no longer loads in English and redirects to `/recipes`.

A path resolves only in the language of its prefix. A Spanish prefix with an English alias, such as `/es/recipes/borscht-with-pork-ribs`, is not found. A language switcher must link to the translated alias, not swap the prefix alone.

A site with more than one language needs Decoupled Router 2.1.0 or later. If a language's prefix isn't its langcode, such as `spanish` for `es`, upgrade Druxt before Decoupled Router. Earlier Druxt releases render those pages empty with Decoupled Router 2.1.0.
