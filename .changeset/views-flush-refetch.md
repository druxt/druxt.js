---
'druxt-views': minor
---

feat(#1019): a view fetches its results again after `druxt/clearCache` or a flush of the results it shows, and keeps its rows on the page while it fetches.

Signing out shows the results an anonymous visitor gets.

Flushing one language or one query with `druxt/views/flushResults` removes those results from the store. Earlier releases answered a flushed query from the store with empty results.
