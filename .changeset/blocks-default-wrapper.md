---
'@druxt/blocks': major
---

feat(#982)!: a site's `DruxtBlockDefault` no longer catches core's plugins, as each resolves its bundled wrapper first.

Theme a plugin with a wrapper by its name, such as `DruxtBlockSystemBrandingBlockUmami`.
