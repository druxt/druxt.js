---
'@druxt/blocks': major
---

feat(#982)!: a site's `DruxtBlockDefault` no longer catches the plugins with a bundled wrapper, as each resolves that wrapper first.

Theme such a plugin with a wrapper by its name, such as `DruxtBlockSystemBrandingBlockUmami`. Any other plugin, such as core's `search_form_block`, still gets `DruxtBlockDefault`.
