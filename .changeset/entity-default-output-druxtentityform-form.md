---
'@druxt/entity': minor
---

feat(#982): the default output of `DruxtEntityForm` is a `<form class="druxt-entity-form">` of `druxt-form__widget` widgets, each holding its label, control, description and errors.

It has an alert, Submit and Reset buttons and a status, under the `form` class policy part. A reference's form renders in a `<details>` as a `<div>`, and a field that allows several values renders a control per value and one more while its cardinality allows. A field's description renders its markup, filtered as Drupal filters it.
