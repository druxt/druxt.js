---
'druxt-blocks': patch
---

fix(#1160): a content block shows again after `druxt/clearCache` on a site that sets `druxt.blocks.query.fields`.

A request for a block now includes the `dependencies` field, and a site can remove it from that option. With a field list, a content block now loads with one request, not two.
