---
'druxt': minor
'druxt-router': minor
---

fix(#1065)!: a page under a language prefix loads in that language, and `/es/recipes` no longer loads in English and redirects to `/recipes`.

A path resolves only in the language of its prefix. A Spanish prefix with an English alias, such as `/es/recipes/borscht-with-pork-ribs`, is not found. A language switcher must link to the translated alias, not swap the prefix alone.

Upgrade to this release before Decoupled Router 2.1.0 if a language's prefix isn't its langcode, such as `spanish` for `es`. Earlier Druxt releases render those pages empty with it.
