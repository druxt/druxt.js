---
'@druxt/core': minor
---

feat(#980): `druxt.static.routes` also takes a list of the resource types to prerender, strings or RegExps, for a site that renders only some of its node and taxonomy term types.

The `druxt:prerender` build hook gets the set of paths for a module or the site to change.
