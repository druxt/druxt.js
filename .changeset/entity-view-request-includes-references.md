---
'@druxt/entity': minor
---

feat(#982): a view's request includes the references its display renders, so a page and its references cost one request.

A label's target comes with only its label and path. A referenced entity rendered in a view mode comes whole, as does an image's or a file's file. `query.depth`, `2` by default, sets how many levels deep. With that default, a media's file arrives with its node. `0` turns it off. The nested entities read the store, and a reference label's request asks for only the label and path.
