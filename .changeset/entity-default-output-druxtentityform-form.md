---
'@druxt/entity': minor
---

feat(#982): the default output of `DruxtEntityForm` is a `<form class="druxt-entity-form">` of `druxt-form__widget` widgets, each holding its label, control, description and errors.

It has an alert, Submit and Reset buttons and a status, under the `form` class policy part. A reference with no picker widget renders its form in a `<details>` as a `<div>`. A multi-value field renders a control per value and one more while its cardinality allows, unless one select or picker edits the whole field. A field's description renders its markup, filtered as Drupal filters it.
