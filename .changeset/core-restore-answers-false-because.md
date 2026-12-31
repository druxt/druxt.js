---
'@druxt/core': minor
---

feat(#980): a `restore()` that answers `false`, because the stores lack what the state names, runs the pipeline again once, before the server renders and at once in the browser. A result that a module in the same app read is an exception, as the app's stores were filled with it.

Under Nuxt's shared prerender data, a later page gets an earlier page's entry with stores of its own that start empty. The pipeline runs again there, so a menu in the layout renders on every prerendered page.
