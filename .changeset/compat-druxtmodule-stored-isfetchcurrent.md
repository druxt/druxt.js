---
'@druxt/compat': minor
---

feat(#984): the options API `DruxtModule` keeps 0.26.0's `stored` setting and `isFetchCurrent()` method.

With `druxt.stored`, a module says what it shows and whether the store holds it. When a cache clear removes that, as a sign-out does, the module fetches again. It shows what it has until the answer arrives. `this.isFetchCurrent(lang)` tells a fetch whether its answer is still for the language and the key it started with.
