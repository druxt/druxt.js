---
'@druxt/entity': minor
---

feat(#982): an empty field renders nothing in a view, its label included, standalone or inside an entity, a reference or not.

A standalone field of an empty reference used to render its label. `DruxtEntity` skips its title when the display shows the label through the label field. It also skips its title when the display shows the label through any field whose formatter is in `druxt.entity.labelFormatters`. That list starts with `title_value_field_formatter`, and a site's list adds to it. A field's output is block level, so a wrapper must not put it in a `<p>`.

A value of `false` or `0` is not empty and renders, where 1.x left it out.
