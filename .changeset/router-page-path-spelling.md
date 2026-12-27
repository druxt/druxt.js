---
'@druxt/router': patch
---

fix(#982): `<DruxtRouter path="/café" />` on the page at `/caf%C3%A9` sets the page's title, canonical link and active route.

The paths were compared as written, and the router took itself for a part of another page.
