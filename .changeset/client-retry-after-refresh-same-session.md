---
'@druxt/client': patch
---

fix(#979): a request that gets a 401 is sent again after the refresh only as the session it was made for.

When another account signs in, or the visitor signs out, as the refresh completes, the request keeps its 401. A write is then never made as the account that signed in meanwhile.
