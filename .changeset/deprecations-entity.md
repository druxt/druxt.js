---
'druxt-entity': patch
---

fix(#1101): a deprecated default `DruxtField` component warns once, not on every mount, with a working link to its entry on the deprecations page.

The deprecated `options` prop of `DruxtField` and `DruxtEntityComponentSuggestionMixin` print a warning too.
