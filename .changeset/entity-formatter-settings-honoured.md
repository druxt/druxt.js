---
'@druxt/entity': minor
---

feat(#982): `DruxtField` honours these settings of Drupal's formatters.

- `string` and `language`: a link to the entity, and a language's native name.
- `basic_string`: line breaks.
- `number_integer` and `number_decimal`: the separators and the scale.
- Dates: the format by name or pattern with its time zone and tooltip, "time ago" text, and a range's separator and ends.
- `link` and `link_separate`: the trim length, the URL display, `rel` and `target`.
- `image`: a link to its content or file, and its loading.
- Files: the description or the URL, or a table of files with their sizes.
- `entity_reference_entity_id`, `email_mailto` and `telephone_link`: the target's id, and email and telephone links.
