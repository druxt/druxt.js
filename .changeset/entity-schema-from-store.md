---
'@druxt/entity': major
---

feat(#982)!: the display's schema comes from the schema store, never from a fetch of the module's own.

A resource type with no schema doesn't render anything of its own, where 1.x showed a development panel.
