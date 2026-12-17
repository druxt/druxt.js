---
'druxt': patch
'druxt-router': patch
---

fix(#1065): a page in another language now loads in that language. The router asked Decoupled Router without the path's language prefix, so `/es/recipes` loaded in English and redirected to `/recipes`, and a link to `/es` ended on the English home page.

The router now asks under the prefix the path starts with, from the `prefixes` setting, and the API proxy adds a Decoupled Router path for each prefix. A page under a prefix that isn't its langcode, such as `/spanish/recipes` for `es`, has its content requested in that language too. A prefix outside ASCII, such as `français`, is matched both as written and as a browser percent-encodes it.

A path now resolves only in the language of its prefix, as Drupal serves it. A Spanish prefix with an English alias, such as `/es/recipes/borscht-with-pork-ribs`, was redirected to the Spanish alias and is now not found. A language switcher that only swaps the prefix needs to link to the translated alias.

Upgrade this release before Decoupled Router 2.1.0 if a language's prefix isn't its langcode, such as `spanish` for `es`. That release reports a page's language under its prefix, and earlier Druxt releases put the langcode in front of `/jsonapi`, so `/spanish` pages request `/es/jsonapi` and render empty. A site whose prefixes are its langcodes, or that has none, is not affected.
