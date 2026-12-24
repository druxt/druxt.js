---
'@druxt/core': minor
---

feat(#980): a contract's `restore()` returns `false` when the stores lack what the payload names, as another page's shared prerender entry gives. The module then reads again, once per instance and key. It doesn't for a payload that an instance in the same app produced.

A read whose inputs moved on while it ran is dropped. Without a wrapper of the site's, a view with exposed filters or an empty area now renders its form or its empty text, where it did not render anything.
