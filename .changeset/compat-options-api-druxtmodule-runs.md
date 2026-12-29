---
'@druxt/compat': minor
---

feat(#984): the options API `DruxtModule` runs a 1.x custom module's `druxt` option on the 2.x contract.

The option runs with the component as `this`, the 1.x `h` in `slots(h)`, and `value` and `input` beside the 2.x model. `this.model`, `this.lang`, `this.$fetch()` and `this.fetchState` are also available.

What `fetchData` wrote to `data()`, and a `model` it set, is sent in the payload. A name in `slots(h)` can be a component of a module that this one extends.
