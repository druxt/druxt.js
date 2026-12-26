---
'@druxt/entity': minor
---

feat(#982): every field formatter and widget in Drupal core has a basic default, or a fallback documented in the README's "What renders and edits out of the box" table.

`DRUXT_FORMATTERS` and `DRUXT_WIDGETS` hold them, and a test checks them against core's plugin list. Widgets follow the form display. A list's `options_select` and `options_buttons` show its labels, `language_select` lists the site's languages, `moderation_state_default` the states the workflow allows, `path` the alias, `text_textarea_with_summary` a summary, and `email_default`, `uri` and `telephone_default` their own input types.
