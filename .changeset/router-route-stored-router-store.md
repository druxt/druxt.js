---
'@druxt/router': minor
---

feat(#982): a route is stored in the router store under its pathname, without a trailing slash, so `/about?page=2`, `/about/` and `/about` are one entry and one Decoupled Router request.

The query is no longer part of the `translate-path` request. Readers of one path while its lookup is in flight share the request, so two breadcrumbs whose trails overlap look each path up once. `druxtRoutePath()` gives the key a path is stored under.
