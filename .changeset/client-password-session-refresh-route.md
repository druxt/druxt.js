---
'@druxt/client': patch
---

fix(#979): with `auth.session`, a session from `passwordClientId` is refreshed at `passwordTokenUrl`, the route it was signed in at.

It was refreshed at `tokenUrl` before, so a site with two routes could sign its users out when their access token expired. A site on `@druxt/core` has one route for both, and nothing changes for it.
