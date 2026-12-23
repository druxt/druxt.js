---
'@druxt/client': minor
---

feat(#979): each set of client headers has its own cache entries.

A response or an index whose request was in flight when the client's headers changed is stored under neither set. `cache.maxSize` bounds each cache area across all its sets: an area stores one kind of answer, such as the content or a module's menus. Past it the area's least recently used entries go, whichever set holds them. An area also keeps a fixed number of sets, the least recently used going first.
