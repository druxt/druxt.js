---
'druxt-entity': patch
---

fix(#1101): a deprecated default `DruxtField` component now warns once, with a link to its own entry on the deprecations page. It warned on every mount, with a link to an address that has moved.

Passing the deprecated `options` prop to `DruxtField`, or using `DruxtEntityComponentSuggestionMixin`, now prints a warning too.
