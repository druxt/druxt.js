---
'@druxt/core': minor
---

feat(#980): an editor's write through the proxy drops the entries for the saved resource and its type's collections.

It also drops every JSON:API Views result, as a listing doesn't identify the entities it shows, and the route lookups on that process. The clear route is still bundled, at `POST /api/_druxt/cache/clear`, and `druxt:cache:clear` still reaches every hold. The parity half of 0.25.0's server cache.
