---
'@druxt/client': minor
---

feat(#979): each set of client headers has its own cache entries.

A `Cookie` header parts none unless `cache.vary` names it, as on 1.x, or `forwardHeaders()` sets it.

A response or an index is stored under the headers its request was sent with, whatever the client's headers become while it is in flight. A client keeps the index it has read: build a client for each set of headers, or call `clearCache()` after `addHeaders()`.

`cache.maxSize` bounds each cache area across all its sets: an area stores one kind of answer, such as the content or a module's menus. Past it the area's least recently used entries go, whichever set holds them. Each URL keeps 32 answers at most.
