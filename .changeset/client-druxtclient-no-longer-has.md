---
'@druxt/client': major
---

feat(#979)!: `DruxtClient` no longer has a `settings` property holding the module settings.

`clientOptions()` picks the client's options out of a site's config, and `resolveDruxtSettings()` merges the module settings from several sources.
