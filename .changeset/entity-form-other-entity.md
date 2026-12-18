---
'druxt-entity': patch
---

fix(#1149): `DruxtEntityForm` sends nothing when it is submitted while another entity loads.

`onSubmit()` returns `false` between a change of the `uuid` prop and the next entity's arrival. Before, a save in that moment went to the previous entity.

With rendering from the store, new in this release, Reset goes back to the entity the form loaded while that entity loads again after `druxt/clearCache`.
