---
'@druxt/views': patch
---

fix(#982): a view whose configuration the reader may not read leaves the filters and the sort out of its request, as on 1.x.

On a view's own route it sent every key of the query as a filter, such as a campaign's `utm_source`. Grant the reader's role access to the view's configuration for the filters to apply.
